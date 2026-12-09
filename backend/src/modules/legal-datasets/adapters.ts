import type { DatasetEntry } from "./registry.js";

const HF_API = "https://datasets-server.huggingface.co";
const FETCH_TIMEOUT_MS = 15_000;

export interface ParquetFileInfo {
  filename: string;
  size: number;
  url: string;
  split: string;
  config: string;
}

export interface DatasetDiscovery {
  revision: string;
  splits: string[];
  totalRows: number | null;
  parquetFiles: ParquetFileInfo[];
  totalSizeBytes: number;
}

export async function discoverDataset(datasetId: string): Promise<DatasetDiscovery> {
  const infoUrl = new URL(`${HF_API}/info`);
  infoUrl.searchParams.set("dataset", datasetId);

  const parquetUrl = new URL(`${HF_API}/parquet`);
  parquetUrl.searchParams.set("dataset", datasetId);

  const [infoRes, parquetRes] = await Promise.all([
    fetch(infoUrl, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }),
    fetch(parquetUrl, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }),
  ]);

  if (!infoRes.ok) throw new Error(`HF_INFO_${infoRes.status}: ${datasetId}`);
  if (!parquetRes.ok) throw new Error(`HF_PARQUET_${parquetRes.status}: ${datasetId}`);

  const infoData = (await infoRes.json()) as Record<string, unknown>;
  const parquetData = (await parquetRes.json()) as { parquet_files?: Array<{ filename: string; size: number; url: string; split: string; config: string }> };

  let revision = "unknown";
  const splits: string[] = [];
  let totalRows: number | null = null;

  const datasetInfo = infoData.dataset_info as Record<string, unknown> | undefined;
  if (datasetInfo) {
    const sha = datasetInfo.sha as string | undefined;
    if (sha) revision = sha;

    const splitsObj = datasetInfo.splits as Record<string, { num_examples?: number }> | undefined;
    if (splitsObj) {
      for (const [name, info] of Object.entries(splitsObj)) {
        splits.push(name);
        if (info.num_examples != null) totalRows = (totalRows ?? 0) + info.num_examples;
      }
    }
  }

  const parquetFiles: ParquetFileInfo[] = (parquetData.parquet_files ?? []).map((f) => ({
    filename: f.filename,
    size: f.size,
    url: f.url,
    split: f.split,
    config: f.config,
  }));

  const totalSizeBytes = parquetFiles.reduce((sum, f) => sum + f.size, 0);

  return { revision, splits, totalRows, parquetFiles, totalSizeBytes };
}

export async function fetchDatasetInfo(entry: DatasetEntry): Promise<DatasetDiscovery> {
  return discoverDataset(entry.id);
}
