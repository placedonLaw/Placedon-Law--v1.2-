/**
 * Azure Blob storage adapter for Hyderabad deployments.
 *
 * The backend authenticates with DefaultAzureCredential (Managed Identity in
 * Azure; the developer's Azure CLI credential locally). Browser uploads use
 * the existing short-lived HMAC capability and are streamed through this API,
 * which lets us enforce the signed content type and exact byte count before
 * Azure commits a block blob. Reads may use short-lived read-only user
 * delegation SAS URLs.
 */

import { DefaultAzureCredential } from "@azure/identity";
import {
  BlobSASPermissions,
  BlobServiceClient,
  SASProtocol,
  generateBlobSASQueryParameters,
  type UserDelegationKey,
} from "@azure/storage-blob";
import { Readable, Transform } from "node:stream";
import { signBlobUploadToken } from "../downloadTokens";
import { BlobUploadSizeError, type StorageAdapter } from "./adapter";
import { normalizeDownloadFilename } from "./filenames";
import { storageReadTimeoutMs } from "./timeouts";

const BLOCK_SIZE = 4 * 1024 * 1024;
const MAX_SAS_TTL_SECONDS = 7 * 24 * 60 * 60;

function backendPublicUrl(): string {
  return (process.env.BACKEND_PUBLIC_URL ?? `http://localhost:${process.env.PORT ?? 3001}`).replace(/\/+$/, "");
}

function isMissingBlob(error: unknown): boolean {
  const candidate = error as { code?: string; statusCode?: number } | null;
  return candidate?.code === "BlobNotFound";
}

function safeBlobName(key: string): string {
  if (!key || key.includes("\0") || key.includes("\\") || key.startsWith("/") || key.split("/").some((part) => part === "." || part === "..")) {
    throw new Error("Invalid Azure Blob key");
  }
  return key;
}

export function createAzureStorageAdapter(): StorageAdapter {
  const account = process.env.AZURE_STORAGE_ACCOUNT;
  const containerName = process.env.AZURE_STORAGE_CONTAINER;
  const enabled = Boolean(account && containerName && process.env.DOWNLOAD_SIGNING_SECRET && process.env.BACKEND_PUBLIC_URL);
  const accountUrl = account ? `https://${account}.blob.core.windows.net` : "";
  let service: BlobServiceClient | undefined;
  let delegation: { key: UserDelegationKey; expiresAt: number } | undefined;

  function serviceClient(): BlobServiceClient {
    if (!account || !containerName) throw new Error("AZURE_STORAGE_ACCOUNT and AZURE_STORAGE_CONTAINER are required");
    service ??= new BlobServiceClient(accountUrl, new DefaultAzureCredential());
    return service;
  }

  function container() {
    if (!containerName) throw new Error("AZURE_STORAGE_CONTAINER is required");
    return serviceClient().getContainerClient(containerName);
  }

  function blob(key: string) {
    return container().getBlockBlobClient(safeBlobName(key));
  }

  async function deleteBlobIfPresent(key: string): Promise<void> {
    try {
      await blob(key).delete();
    } catch (error) {
      if (!isMissingBlob(error)) throw error;
    }
  }

  async function userDelegationKey(expiresIn: number): Promise<UserDelegationKey> {
    const now = Date.now();
    if (delegation && delegation.expiresAt > now + expiresIn * 1000 + 60_000) return delegation.key;
    const startsOn = new Date(now - 5 * 60_000);
    const expiresOn = new Date(now + Math.max(expiresIn, 15 * 60) * 1000 + 5 * 60_000);
    const key = await serviceClient().getUserDelegationKey(startsOn, expiresOn);
    delegation = { key, expiresAt: expiresOn.getTime() };
    return key;
  }

  async function signedReadUrl(key: string, expiresIn: number, contentDisposition?: string): Promise<string> {
    if (!account || !containerName) throw new Error("Azure Blob storage is not configured");
    if (!Number.isSafeInteger(expiresIn) || expiresIn < 1 || expiresIn > MAX_SAS_TTL_SECONDS) {
      throw new Error("Azure download URL lifetime must be between 1 second and 7 days");
    }
    const now = Date.now();
    const startsOn = new Date(now - 5 * 60_000);
    const expiresOn = new Date(now + expiresIn * 1000);
    const delegationKey = await userDelegationKey(expiresIn);
    const sas = generateBlobSASQueryParameters({
      containerName,
      blobName: safeBlobName(key),
      permissions: BlobSASPermissions.parse("r"),
      startsOn,
      expiresOn,
      protocol: SASProtocol.Https,
      contentDisposition,
    }, delegationKey, account).toString();
    return `${blob(key).url}?${sas}`;
  }

  async function writeBlobFromStream(key: string, body: Readable, maxBytes: number, contentType: string): Promise<number> {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new BlobUploadSizeError();
    let written = 0;
    let aborted = false;
    const bounded = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        if (chunk.length > maxBytes - written) {
          callback(new BlobUploadSizeError());
          return;
        }
        written += chunk.length;
        callback(null, chunk);
      },
      flush(callback) {
        if (written !== maxBytes) callback(new BlobUploadSizeError());
        else callback();
      },
    });
    const cancel = (error: Error) => bounded.destroy(error);
    const onAborted = () => { aborted = true; bounded.destroy(new Error("Upload aborted")); };
    const onClose = () => { if (!body.readableEnded) onAborted(); };
    body.once("error", cancel);
    body.once("aborted", onAborted);
    body.once("close", onClose);
    try {
      if (body.destroyed) throw new Error("Upload aborted");
      body.pipe(bounded);
      await blob(key).uploadStream(bounded, BLOCK_SIZE, 5, {
        blobHTTPHeaders: { blobContentType: contentType },
      });
      if (aborted || written !== maxBytes) throw new BlobUploadSizeError();
      return written;
    } finally {
      body.unpipe(bounded);
      body.off("error", cancel);
      body.off("aborted", onAborted);
      body.off("close", onClose);
      if (!body.readableEnded && !body.destroyed) body.resume();
    }
  }

  return {
    enabled,
    configurationHint: "AZURE_STORAGE_ACCOUNT, AZURE_STORAGE_CONTAINER, BACKEND_PUBLIC_URL, and DOWNLOAD_SIGNING_SECRET must be set when STORAGE_DRIVER=azure; grant the app identity Blob Data Contributor and Storage Blob Delegator roles",

    async uploadFile(key, content, contentType) {
      await blob(key).uploadData(Buffer.from(content), { blobHTTPHeaders: { blobContentType: contentType } });
    },

    async uploadFileFromPath(key, filePath, contentType) {
      await blob(key).uploadFile(filePath, { blobHTTPHeaders: { blobContentType: contentType } });
    },

    async getSignedUploadUrl(key, contentType, expectedSizeBytes, expiresIn) {
      const token = signBlobUploadToken(key, contentType, expectedSizeBytes, expiresIn);
      return `${backendPublicUrl()}/download/signed/${token}`;
    },

    async downloadFile(key) {
      try {
        const abortSignal = AbortSignal.timeout(storageReadTimeoutMs());
        const response = await blob(key).downloadToBuffer(0, undefined, { abortSignal });
        return response.buffer.slice(response.byteOffset, response.byteOffset + response.byteLength) as ArrayBuffer;
      } catch (error) {
        if (isMissingBlob(error)) return null;
        throw error;
      }
    },

    async openReadStream(key, options) {
      try {
        const response = await blob(key).download(0, undefined, { abortSignal: options?.signal });
        const body = (response.readableStreamBody as Readable | undefined) ?? null;
        if (!body || !options?.signal) return body;
        const stop = () => body.destroy(options.signal?.reason instanceof Error ? options.signal.reason : undefined);
        if (options.signal.aborted) stop();
        else {
          options.signal.addEventListener("abort", stop, { once: true });
          body.once("close", () => options.signal?.removeEventListener("abort", stop));
        }
        return body;
      } catch (error) {
        if (isMissingBlob(error)) return null;
        throw error;
      }
    },

    async headFile(key) {
      try {
        const properties = await blob(key).getProperties();
        return { size: properties.contentLength ?? 0, etag: properties.etag ?? null, contentType: properties.contentType ?? null };
      } catch (error) {
        if (isMissingBlob(error)) return null;
        throw error;
      }
    },

    async listFiles(prefix) {
      const keys: string[] = [];
      for await (const item of container().listBlobsFlat({ prefix })) keys.push(item.name);
      return keys;
    },

    async copyFile(sourceKey, targetKey) {
      const source = await blob(sourceKey).download();
      if (!source.readableStreamBody) throw new Error("Azure Blob copy source has no body");
      await blob(targetKey).uploadStream(source.readableStreamBody as Readable, BLOCK_SIZE, 5, {
        blobHTTPHeaders: { blobContentType: source.contentType ?? "application/octet-stream" },
      });
    },

    async deleteFile(key) {
      await deleteBlobIfPresent(key);
    },

    async getSignedUrl(key, expiresIn, responseContentDisposition, downloadFilename) {
      const disposition = responseContentDisposition ?? (downloadFilename ? `attachment; filename="${normalizeDownloadFilename(downloadFilename)}"` : undefined);
      return signedReadUrl(key, expiresIn, disposition);
    },

    writeBlobFromStream: (key, body, maxBytes, contentType = "application/octet-stream") =>
      writeBlobFromStream(key, body, maxBytes, contentType),
    async discardBlob(key) { await deleteBlobIfPresent(key); },
  };
}
