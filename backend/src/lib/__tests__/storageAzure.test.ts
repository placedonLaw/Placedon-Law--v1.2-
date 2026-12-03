import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";

const { state } = vi.hoisted(() => ({
  state: {
    committed: [] as Array<{ bytes: number; contentType?: string }>,
    sasRequest: undefined as Record<string, unknown> | undefined,
  },
}));

vi.mock("@azure/identity", () => ({
  DefaultAzureCredential: class DefaultAzureCredential {},
}));

vi.mock("@azure/storage-blob", () => ({
  BlobSASPermissions: { parse: (value: string) => value },
  SASProtocol: { Https: "https" },
  generateBlobSASQueryParameters: (request: Record<string, unknown>) => {
    state.sasRequest = request;
    return { toString: () => "sas-token" };
  },
  BlobServiceClient: class BlobServiceClient {
    constructor(_url: string, _credential: unknown) {}
    getContainerClient() {
      return {
        getBlockBlobClient: () => ({
          url: "https://example.blob.core.windows.net/legal/key",
          uploadStream: async (body: Readable, _blockSize: number, _concurrency: number, options: { blobHTTPHeaders: { blobContentType: string } }) => {
            let bytes = 0;
            for await (const chunk of body) bytes += Buffer.byteLength(chunk as Buffer);
            state.committed.push({ bytes, contentType: options.blobHTTPHeaders.blobContentType });
          },
        }),
      };
    }
    async getUserDelegationKey() { return {}; }
  },
}));

async function loadAzureAdapter() {
  vi.resetModules();
  process.env.AZURE_STORAGE_ACCOUNT = "placedonfileshyd";
  process.env.AZURE_STORAGE_CONTAINER = "legal";
  process.env.DOWNLOAD_SIGNING_SECRET = "test-signing-secret";
  process.env.BACKEND_PUBLIC_URL = "https://api.example.test";
  const { createAzureStorageAdapter } = await import("../storage/azure.js");
  return createAzureStorageAdapter();
}

beforeEach(() => { state.committed = []; state.sasRequest = undefined; });
afterEach(() => {
  for (const name of ["AZURE_STORAGE_ACCOUNT", "AZURE_STORAGE_CONTAINER", "DOWNLOAD_SIGNING_SECRET", "BACKEND_PUBLIC_URL"]) delete process.env[name];
});

describe("Azure Blob storage adapter", () => {
  it("streams the exact signed byte count and preserves the signed content type", async () => {
    const adapter = await loadAzureAdapter();
    expect(adapter.enabled).toBe(true);
    expect(await adapter.writeBlobFromStream!("uploads/u1/file.pdf", Readable.from([Buffer.from("pdf")]), 3, "application/pdf")).toBe(3);
    expect(state.committed).toEqual([{ bytes: 3, contentType: "application/pdf" }]);
  });

  it("does not commit bodies shorter or longer than the signed size", async () => {
    const adapter = await loadAzureAdapter();
    await expect(adapter.writeBlobFromStream!("uploads/u1/short.pdf", Readable.from([Buffer.from("x")]), 2, "application/pdf")).rejects.toMatchObject({ name: "BlobUploadSizeError" });
    await expect(adapter.writeBlobFromStream!("uploads/u1/long.pdf", Readable.from([Buffer.from("xxx")]), 2, "application/pdf")).rejects.toMatchObject({ name: "BlobUploadSizeError" });
    expect(state.committed).toEqual([]);
  });

  it("returns a short-lived backend upload capability instead of an unrestricted blob SAS", async () => {
    const adapter = await loadAzureAdapter();
    const url = await adapter.getSignedUploadUrl("uploads/u1/file.pdf", "application/pdf", 3, 60);
    expect(url).toMatch(/^https:\/\/api\.example\.test\/download\/signed\//);
    expect(url).not.toContain("blob.core.windows.net");
  });

  it("signs HTTPS read-only downloads for one object with a bounded lifetime", async () => {
    const adapter = await loadAzureAdapter();
    const url = await adapter.getSignedUrl("documents/u1/file.pdf", 900, "attachment; filename=\"file.pdf\"");
    expect(url).toBe("https://example.blob.core.windows.net/legal/key?sas-token");
    expect(state.sasRequest).toMatchObject({
      containerName: "legal",
      blobName: "documents/u1/file.pdf",
      permissions: "r",
      protocol: "https",
      contentDisposition: "attachment; filename=\"file.pdf\"",
    });
    await expect(adapter.getSignedUrl("documents/u1/file.pdf", 7 * 24 * 60 * 60 + 1)).rejects.toThrow("between 1 second and 7 days");
  });
});
