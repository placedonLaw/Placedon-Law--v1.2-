import {
  futureConnectorSpecSchema,
  type AiRagPermission,
  type FutureConnectorSpec,
  type LegalDocument,
  type RightsStatus,
  type TechnicalAccessStatus,
} from "./schema.js";

// ── Unified M1 Service Interfaces (no duplicate auth/DB/storage/queues) ─────

export interface CompanyIdentityCandidate {
  cin: string | null;
  companyName: string;
  companyClass: "private" | "public" | "opc" | null;
  incorporationDate: string | null;
  registeredOffice: string | null;
  state: string | null;
  roc: string | null;
  companyStatus: string | null;
  isListed: boolean | null;
  sourceId: string;
  sourceVersion: string;
  retrievedAt: string;
  contentHash: string;
  matchConfidence: number;
  requiresHumanConfirmation: boolean;
}

export interface CompanyRegistry {
  findByCin(cin: string): Promise<CompanyIdentityCandidate | null>;
  searchByName(query: string, limit?: number): Promise<readonly CompanyIdentityCandidate[]>;
}

export interface LegalSourceStatus {
  id: string;
  rightsStatus: RightsStatus;
  technicalAccessStatus: TechnicalAccessStatus;
  aiRagPermission: AiRagPermission;
  lastSynchronization: string | null;
  operational: boolean;
}

export interface LegalSourceRegistry {
  listConnectorSpecs(): readonly FutureConnectorSpec[];
  getConnectorStatus(id: string): LegalSourceStatus | null;
}

export interface CorporateEventRecord {
  id: string;
  companyId: string;
  eventType: string;
  eventDate: string | null;
  sourceId: string;
  evidenceId: string;
  retrievedAt: string;
  contentHash: string;
  humanConfirmed: boolean;
}

export interface CorporateEventService {
  listByCompany(companyId: string): Promise<readonly CorporateEventRecord[]>;
}

export interface EvidenceRecord {
  id: string;
  sourceId: string;
  sourceUrl: string;
  sourceVersion: string;
  retrievedAt: string;
  publishedAt: string | null;
  contentHash: string;
  rightsStatus: RightsStatus;
  parserVersion: string;
  reviewStatus: "unverified" | "sample_checked" | "lawyer_reviewed";
}

export interface LegalEvidenceService {
  getEvidence(evidenceId: string): Promise<EvidenceRecord | null>;
  normalizeToCanonicalDocument(raw: unknown): LegalDocument;
}

export interface TribunalProceedingRecord {
  id: string;
  companyId: string;
  tribunal: "NCLT" | "NCLAT" | "SC" | "HC" | "IBBI";
  bench: string | null;
  caseNumber: string;
  cnr: string | null;
  filingDate: string | null;
  orderDate: string | null;
  originalOrderUrl: string | null;
  sourceProvider: string;
  retrievedAt: string;
  verificationState: "unverified" | "sample_checked" | "lawyer_reviewed";
}

export interface ProceedingService {
  listByCompany(companyId: string): Promise<readonly TribunalProceedingRecord[]>;
}

// ── Future Connector Specifications (Interfaces & Metadata Only) ────────────
// None of these declare fake operational adapters. Operational state stays false
// unless an actual verified adapter exists and passes rights/credential gates.

const RAW_FUTURE_CONNECTOR_SPECS: readonly FutureConnectorSpec[] = [
  // Hugging Face candidates
  {
    id: "hf.open_india_law",
    name: "Open India Law (Vaquill-AI)",
    category: "HUGGING_FACE",
    rightsStatus: "UNVERIFIED",
    technicalAccessStatus: "API_AVAILABLE",
    coverage: "Central/state legislation & judgment metadata chunks (5-Act subset v2026.08.1 already held locally)",
    authenticationMethod: "None (public Parquet/OSS CDN)",
    retentionPolicy: "5-Act legislation snapshot retained with attribution; judgment/tribunal slices not cleared for bulk retention",
    aiRagPermission: "UNVERIFIED",
    lastSynchronization: "2026-12-04T00:00:00Z",
    attributionRequirements: "Attribution: Open India Law v2026.08.1 (CC-BY-4.0 claim) + underlying India Code URLs",
    officialPortalUrl: "https://github.com/Vaquill-AI/open-india-law",
    operational: false,
    notes: "5-Act central legislation slice is separately held under in.central_corporate_law; judgment/tribunal slices stay disabled until upstream rights review.",
  },
  {
    id: "hf.overthelex",
    name: "OverTheLex Indian Court Decisions",
    category: "HUGGING_FACE",
    rightsStatus: "UNVERIFIED",
    technicalAccessStatus: "API_AVAILABLE",
    coverage: "14.6M SC + 25 High Court decisions (1950-2026), ~23.1 GB Parquet",
    authenticationMethod: "Hugging Face Datasets REST API",
    retentionPolicy: "Evaluation-only metadata inspection; bulk download/retention blocked",
    aiRagPermission: "UNVERIFIED",
    lastSynchronization: null,
    attributionRequirements: "CC-BY-4.0 claim on HF card; upstream eCourts redistribution terms unverified",
    officialPortalUrl: "https://huggingface.co/datasets/overthelex/indian-court-decisions",
    operational: false,
    notes: "In legal-datasets registry as UNVERIFIED.",
  },
  {
    id: "hf.inlegalner",
    name: "OpenNyAI InLegalNER",
    category: "HUGGING_FACE",
    rightsStatus: "UNVERIFIED",
    technicalAccessStatus: "API_AVAILABLE",
    coverage: "46,545 NER entities across 14 Indian legal entity types (NLLP 2022)",
    authenticationMethod: "Hugging Face Datasets REST API",
    retentionPolicy: "Evaluation benchmark only until SC source provenance verified",
    aiRagPermission: "EVALUATION_ONLY",
    lastSynchronization: null,
    attributionRequirements: "Cite OpenNyAI NLLP 2022 (MIT on annotations; upstream SC judgment provenance unverified)",
    officialPortalUrl: "https://huggingface.co/datasets/opennyaiorg/InLegalNER",
    operational: false,
    notes: "Registered as UNVERIFIED in registry.ts.",
  },
  {
    id: "hf.inlegalbert",
    name: "InLegalBERT (law-ai/InLegalBERT)",
    category: "HUGGING_FACE",
    rightsStatus: "UNVERIFIED",
    technicalAccessStatus: "API_AVAILABLE",
    coverage: "Pretrained Indian legal BERT encoder (model weights; silver NER derivative)",
    authenticationMethod: "Hugging Face Hub",
    retentionPolicy: "Blocked for production fine-tuning/inference until license clarified on model card/paper",
    aiRagPermission: "UNVERIFIED",
    lastSynchronization: null,
    attributionRequirements: "Cite Paul et al. (ICAIL 2023); no license stated on HF model card",
    officialPortalUrl: "https://huggingface.co/law-ai/InLegalBERT",
    operational: false,
    notes: "Blocked per DATASET_LICENSE_REGISTER.md (no stated license on HF model card).",
  },

  // Government candidates
  {
    id: "gov.data_gov_in_mca_master",
    name: "data.gov.in MCA Company Master Data",
    category: "GOVERNMENT",
    rightsStatus: "VERIFIED_PERMITTED",
    technicalAccessStatus: "CREDENTIAL_REQUIRED",
    coverage: "Registered company master snapshots (CIN, name, class, ROC, status) — lags live MCA register",
    authenticationMethod: "API Key + Resource UUID (DATA_GOV_IN_API_KEY, DATA_GOV_IN_COMPANY_MASTER_RESOURCE_ID)",
    retentionPolicy: "Query-only lookup with updated_date surfaced; do not mirror bulk CSV without GODL verification",
    aiRagPermission: "ALLOWED",
    lastSynchronization: null,
    attributionRequirements: "Ministry of Corporate Affairs via Open Government Data Platform India (GODL)",
    officialPortalUrl: "https://data.gov.in/catalog/company-master-data",
    operational: false,
    notes: "Existing connector lives in legalResearch.connectors.ts (in.mca_company_master); M2 integrates it with CompanyRegistry + user-upload fallback.",
  },
  {
    id: "gov.india_code",
    name: "India Code (Official Central & State Legislation)",
    category: "GOVERNMENT",
    rightsStatus: "PERMISSION_REQUIRED",
    technicalAccessStatus: "PORTAL_ONLY",
    coverage: "Authoritative consolidated central Acts & DSpace REST metadata API",
    authenticationMethod: "None (public portal; bitstream PDFs require Content-Type + %PDF validation)",
    retentionPolicy: "Link and verify against official URLs; historical pre-amendment wording requires Gazette corroboration",
    aiRagPermission: "PERMISSION_REQUIRED",
    lastSynchronization: null,
    attributionRequirements: "Legislative Department, Ministry of Law and Justice (India Code)",
    officialPortalUrl: "https://www.indiacode.gov.in/",
    operational: false,
    notes: "Portal link in legalResearch.policy.ts; Python reference ingestion in placedon-law-backend.",
  },
  {
    id: "gov.egazette",
    name: "e-Gazette of India",
    category: "GOVERNMENT",
    rightsStatus: "UNVERIFIED",
    technicalAccessStatus: "PORTAL_ONLY",
    coverage: "Official commencement notifications, rules, and amending Acts",
    authenticationMethod: "None (public portal; terms page unread/500 in prior probe)",
    retentionPolicy: "No automated bulk caching until terms are verified",
    aiRagPermission: "UNVERIFIED",
    lastSynchronization: null,
    attributionRequirements: "Department of Publication, Government of India",
    officialPortalUrl: "https://egazette.gov.in/",
    operational: false,
    notes: "Referenced in placedon-law-backend/checker/feeds/egazette.py (non-commercial/unread terms).",
  },
  {
    id: "gov.ibbi",
    name: "IBBI Public Announcements",
    category: "GOVERNMENT",
    rightsStatus: "VERIFIED_PERMITTED",
    technicalAccessStatus: "API_AVAILABLE",
    coverage: "CIRP and liquidation public announcements (20 rows/page; absence is FLOOR, not solvency)",
    authenticationMethod: "None (public HTML GET; robots.txt 404)",
    retentionPolicy: "Retain verbatim announcement metadata + PDF link with mandatory attribution; never infer solvency from absence",
    aiRagPermission: "PERMISSION_REQUIRED",
    lastSynchronization: null,
    attributionRequirements: "Source: Insolvency and Bankruptcy Board of India (ibbi.gov.in), public announcements. Reproduced under IBBI's Copyright Policy.",
    officialPortalUrl: "https://ibbi.gov.in/public-announcement",
    operational: true,
    notes: "Operational bounded connector implemented in backend/src/modules/insolvency/ (M3), aligned with placedon-law-backend/checker/feeds/ibbi.py.",
  },

  // Courts & tribunals candidates
  {
    id: "court.supreme_court_escr",
    name: "Supreme Court of India (e-SCR)",
    category: "COURTS_AND_TRIBUNALS",
    rightsStatus: "PERMISSION_REQUIRED",
    technicalAccessStatus: "PORTAL_ONLY",
    coverage: "Official Supreme Court judgment search",
    authenticationMethod: "None (public web portal)",
    retentionPolicy: "Portal link only; website policy allows reproduction with acknowledgement and forbids misleading use (not CC-BY)",
    aiRagPermission: "PERMISSION_REQUIRED",
    lastSynchronization: null,
    attributionRequirements: "Prominent acknowledgement to Supreme Court of India",
    officialPortalUrl: "https://scr.sci.gov.in/scrsearch/",
    operational: false,
    notes: "Portal link in legalResearch.policy.ts; AWS Open Data mirror tracked separately in registry.ts as UNVERIFIED.",
  },
  {
    id: "court.high_courts_ecourts",
    name: "High Courts (eCourts Judgments)",
    category: "COURTS_AND_TRIBUNALS",
    rightsStatus: "PERMISSION_REQUIRED",
    technicalAccessStatus: "PORTAL_ONLY",
    coverage: "25 High Courts across India (sibling AWS bucket is ~19.4M judgments / 1.4 TiB — out of scope for bulk)",
    authenticationMethod: "None (public web portal)",
    retentionPolicy: "Portal link only; no bulk ingestion",
    aiRagPermission: "PERMISSION_REQUIRED",
    lastSynchronization: null,
    attributionRequirements: "eCourts Services / respective High Court",
    officialPortalUrl: "https://judgments.ecourts.gov.in/",
    operational: false,
    notes: "Portal link only; never point SC adapter at the 1.4 TiB High Court bucket.",
  },
  {
    id: "court.nclt",
    name: "NCLT (National Company Law Tribunal)",
    category: "COURTS_AND_TRIBUNALS",
    rightsStatus: "PERMISSION_REQUIRED",
    technicalAccessStatus: "BLOCKED",
    coverage: "CIRP petitions, admission/liquidation/dissolution orders across NCLT benches",
    authenticationMethod: "Session / CAPTCHA gated web portal (no bulk API)",
    retentionPolicy: "Do not scrape or bypass CAPTCHA; use licensed partner API or user-uploaded orders only",
    aiRagPermission: "PERMISSION_REQUIRED",
    lastSynchronization: null,
    attributionRequirements: "National Company Law Tribunal",
    officialPortalUrl: "https://nclt.gov.in/order",
    operational: false,
    notes: "Scraping explicitly prohibited; scheduled for M5 via authorized partner or user upload.",
  },
  {
    id: "court.nclat",
    name: "NCLAT (National Company Law Appellate Tribunal)",
    category: "COURTS_AND_TRIBUNALS",
    rightsStatus: "PERMISSION_REQUIRED",
    technicalAccessStatus: "PORTAL_ONLY",
    coverage: "Appellate insolvency and company law orders/judgments",
    authenticationMethod: "Public web portal (no documented bulk API)",
    retentionPolicy: "Do not scrape; use licensed partner API or user-uploaded orders only",
    aiRagPermission: "PERMISSION_REQUIRED",
    lastSynchronization: null,
    attributionRequirements: "National Company Law Appellate Tribunal",
    officialPortalUrl: "https://nclat.nic.in/",
    operational: false,
    notes: "Scraping explicitly prohibited; scheduled for M5 via authorized partner or user upload.",
  },
  {
    id: "court.ecourtsindia_partner",
    name: "eCourtsIndia Partner API",
    category: "COURTS_AND_TRIBUNALS",
    rightsStatus: "PERMISSION_REQUIRED",
    technicalAccessStatus: "CREDENTIAL_REQUIRED",
    coverage: "Indexed SC, HC, District, and Tribunal (including NCLT/NCLAT) dockets by CNR/query",
    authenticationMethod: "Bearer Token (ECOURTSINDIA_API_TOKEN + ECOURTSINDIA_API_ENABLED + rights ack)",
    retentionPolicy: "Bounded per-query retrieval; governed by commercial partner contract",
    aiRagPermission: "PERMISSION_REQUIRED",
    lastSynchronization: null,
    attributionRequirements: "eCourtsIndia (independent data provider; verify against original court record)",
    officialPortalUrl: "https://ecourtsindia.com/",
    operational: false,
    notes: "Existing connector in legalResearch.connectors.ts gated by rights and token env flags.",
  },

  // Firm document systems
  {
    id: "firm.google_drive",
    name: "Google Drive",
    category: "FIRM_SYSTEMS",
    rightsStatus: "PERMISSION_REQUIRED",
    technicalAccessStatus: "CREDENTIAL_REQUIRED",
    coverage: "Firm/matter-authorized client documents and workspaces",
    authenticationMethod: "OAuth 2.0 per-user/workspace grant (tenant-isolated)",
    retentionPolicy: "Tenant-owned; purged on matter/user deletion",
    aiRagPermission: "PERMISSION_REQUIRED",
    lastSynchronization: null,
    attributionRequirements: "Internal client/firm document",
    operational: false,
    notes: "Future firm connector contract; existing Google Workspace approval controls live in migrations/docs.",
  },
  {
    id: "firm.sharepoint",
    name: "Microsoft SharePoint",
    category: "FIRM_SYSTEMS",
    rightsStatus: "PERMISSION_REQUIRED",
    technicalAccessStatus: "CREDENTIAL_REQUIRED",
    coverage: "Matter sites and document libraries",
    authenticationMethod: "Microsoft Graph OAuth 2.0 (delegated/app permissions)",
    retentionPolicy: "Tenant-owned; respect matter ACLs",
    aiRagPermission: "PERMISSION_REQUIRED",
    lastSynchronization: null,
    attributionRequirements: "Internal client/firm document",
    operational: false,
    notes: "Interface contract only in M1.",
  },
  {
    id: "firm.onedrive",
    name: "Microsoft OneDrive",
    category: "FIRM_SYSTEMS",
    rightsStatus: "PERMISSION_REQUIRED",
    technicalAccessStatus: "CREDENTIAL_REQUIRED",
    coverage: "Individual lawyer working files",
    authenticationMethod: "Microsoft Graph OAuth 2.0",
    retentionPolicy: "User/matter-scoped",
    aiRagPermission: "PERMISSION_REQUIRED",
    lastSynchronization: null,
    attributionRequirements: "Internal client/firm document",
    operational: false,
    notes: "Interface contract only in M1.",
  },
  {
    id: "firm.imanage",
    name: "iManage Work",
    category: "FIRM_SYSTEMS",
    rightsStatus: "PERMISSION_REQUIRED",
    technicalAccessStatus: "CREDENTIAL_REQUIRED",
    coverage: "Law firm DMS workspaces, ethical walls, and document versions",
    authenticationMethod: "OAuth 2.0 / iManage Work REST API",
    retentionPolicy: "Must enforce matter ethical-wall permissions on every read",
    aiRagPermission: "PERMISSION_REQUIRED",
    lastSynchronization: null,
    attributionRequirements: "Internal client/firm document",
    operational: false,
    notes: "Interface contract only in M1.",
  },
  {
    id: "firm.netdocuments",
    name: "NetDocuments",
    category: "FIRM_SYSTEMS",
    rightsStatus: "PERMISSION_REQUIRED",
    technicalAccessStatus: "CREDENTIAL_REQUIRED",
    coverage: "Cloud DMS cabinets, matters, and saved searches",
    authenticationMethod: "OAuth 2.0 / NetDocuments REST API",
    retentionPolicy: "Matter-scoped; tenant isolation required",
    aiRagPermission: "PERMISSION_REQUIRED",
    lastSynchronization: null,
    attributionRequirements: "Internal client/firm document",
    operational: false,
    notes: "Interface contract only in M1.",
  },
  {
    id: "firm.outlook",
    name: "Microsoft Outlook",
    category: "FIRM_SYSTEMS",
    rightsStatus: "PERMISSION_REQUIRED",
    technicalAccessStatus: "CREDENTIAL_REQUIRED",
    coverage: "Matter correspondence and filing attachments",
    authenticationMethod: "Microsoft Graph OAuth 2.0",
    retentionPolicy: "Strict user consent + privilege/retention controls",
    aiRagPermission: "PERMISSION_REQUIRED",
    lastSynchronization: null,
    attributionRequirements: "Internal client/firm correspondence",
    operational: false,
    notes: "Interface contract only in M1.",
  },
];

export const FUTURE_CONNECTOR_SPECS: readonly FutureConnectorSpec[] = RAW_FUTURE_CONNECTOR_SPECS.map((spec) =>
  futureConnectorSpecSchema.parse(spec),
);

export function listFutureConnectorSpecs(): readonly FutureConnectorSpec[] {
  return FUTURE_CONNECTOR_SPECS;
}

export function getFutureConnectorSpec(id: string): FutureConnectorSpec | undefined {
  return FUTURE_CONNECTOR_SPECS.find((spec) => spec.id === id);
}
