import { describe, expect, it } from "vitest";
import {
  IBBI_ATTRIBUTION_TEXT,
  IBBI_BLINDNESS,
  IBBI_ENTRY_URL,
  IBBI_EXPECTED_HEADER,
  IbbiFetchError,
  buildIbbiObservation,
  classifyAnnouncementType,
  fetchIbbiListingPage,
  ibbiPageUrl,
  normalizeIbbiPdfUrl,
  parseIbbiDateToIso,
  parseIbbiListingHtml,
} from "../insolvency.ibbi";

function makeTableHtml(header: readonly string[], rows: readonly string[][], totalText = "Total Records -14835"): string {
  const th = `<tr>${header.map((c) => `<th>${c}</th>`).join("")}</tr>`;
  const trs = rows
    .map((cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`)
    .join("");
  return `<p>${totalText}</p><table>${th}${trs}</table>`;
}

const VALID_HEADER = [
  "S. No.",
  "Type of PA",
  "Date of Announcement",
  "Last date of Submission",
  "Name of Corporate Debtor",
  "Name of Applicant",
  "Name of Insolvency Professional",
  "Public Announcement",
  "Remarks",
];

const SAMPLE_HTML = makeTableHtml(VALID_HEADER, [
  [
    "1",
    "Public Announcement of Corporate Insolvency Resolution Process",
    "14-09-2026",
    "25-09-2026",
    "ACME LEGAL TECH PRIVATE LIMITED (U72900MH2015PTC261234)",
    "Abhyudaya Co-operative Bank &amp; Co",
    "Mr. Anil Vrijdas Rajkotia",
    '<a href="https://ibbi.gov.in//uploads/press/abc.pdf">(1.95 MB)</a>',
    "",
  ],
  [
    "2",
    "Public Announcement of Voluntary Liquidation",
    "15-09-2026",
    "10-10-2026",
    "HUBLI HOTELS PRIVATE LIMITED",
    "HUBLI HOTELS PRIVATE LIMITED",
    "Mr. Thirupal Gorige",
    "(2.07 MB)",
    "voluntary exit",
  ],
  [
    "3",
    "Public Announcement of Liquidation Process",
    "16-09-2026",
    "30-09-2026",
    "BETA STEEL INDUSTRIES LIMITED",
    "State Bank of India",
    "Ms. Meera Sharma",
    '<a href="https://evil.example.com/phishing.pdf">(1.1 MB)</a>',
    "liquidation order",
  ],
]);

describe("insolvency IBBI connector & parser", () => {
  it("parses rows accurately, normalizes ibbi.gov.in double slashes, rejects off-host PDFs, and attaches ATTRIBUTION + FLOOR blindness", () => {
    const obs = buildIbbiObservation({
      html: SAMPLE_HTML,
      retrievedAt: "2026-12-13T10:00:00.000Z",
    });

    expect(obs.headerMatched).toBe(true);
    expect(obs.parsedCount).toBe(3);
    expect(obs.totalRecordsStated).toBe(14835);
    expect(obs.licence).toBe("ATTRIBUTION");
    expect(obs.blindness).toBe(IBBI_BLINDNESS);
    expect(obs.attribution).toBe(IBBI_ATTRIBUTION_TEXT);
    expect(obs.attribution).toContain("Insolvency and Bankruptcy Board of India");
    expect(obs.absenceMeans).toContain("NOT 'this company is not in insolvency'");
    expect(obs.contentSha256).toMatch(/^[0-9a-f]{64}$/);

    const [cirp, voluntary, liquidation] = obs.announcements;
    expect(cirp.proceedingCategory).toBe("CIRP");
    expect(cirp.announcedDate).toBe("2026-09-14");
    expect(cirp.lastSubmissionDate).toBe("2026-09-25");
    expect(cirp.applicant).toBe("Abhyudaya Co-operative Bank & Co");
    expect(cirp.embeddedCin).toBe("U72900MH2015PTC261234");
    expect(cirp.documentUrl).toBe("https://ibbi.gov.in/uploads/press/abc.pdf");

    expect(voluntary.proceedingCategory).toBe("VOLUNTARY_LIQUIDATION");
    expect(voluntary.documentUrl).toBe("");

    expect(liquidation.proceedingCategory).toBe("LIQUIDATION");
    // Off-host PDF link is refused cleanly
    expect(liquidation.documentUrl).toBe("");
  });

  it("refuses positional extraction when table columns are reordered rather than mis-mapping debtors", () => {
    const swapped = [...IBBI_EXPECTED_HEADER];
    [swapped[4], swapped[5]] = [swapped[5], swapped[4]];
    const swappedHtml = makeTableHtml(swapped, [
      ["1", "CIRP", "14-09-2026", "25-09-2026", "Applicant First", "Debtor Swapped", "IP", "PDF", ""],
    ]);

    const parsed = parseIbbiListingHtml(swappedHtml);
    expect(parsed.headerMatched).toBe(false);
    expect(parsed.announcements).toEqual([]);
    expect(parsed.totalRecordsStated).toBe(14835);

    const obs = buildIbbiObservation({ html: swappedHtml });
    expect(obs.emptyMeans).toContain("NOT 'no announcements were published'");
  });

  it("validates page bounds, dates, PDF URLs, and category classification", () => {
    expect(ibbiPageUrl(1)).toBe(IBBI_ENTRY_URL);
    expect(ibbiPageUrl(3)).toBe(`${IBBI_ENTRY_URL}?page=3`);
    expect(() => ibbiPageUrl(0)).toThrow(IbbiFetchError);
    expect(() => ibbiPageUrl(26)).toThrow(IbbiFetchError);

    expect(parseIbbiDateToIso("31-02-2026")).toBeNull();
    expect(parseIbbiDateToIso("29-02-2024")).toBe("2024-02-29");
    expect(classifyAnnouncementType("Pre-Packaged Insolvency Resolution Process")).toBe("PRE_PACK_CIRP");
    expect(normalizeIbbiPdfUrl('<a href="/uploads/pa/order1.pdf">pdf</a>')).toBe(
      "https://ibbi.gov.in/uploads/pa/order1.pdf",
    );
  });

  it("enforces ibbi.gov.in host allowlist on redirects and caps response size", async () => {
    await expect(
      fetchIbbiListingPage({
        fetchFn: (async () =>
          new Response(null, {
            status: 302,
            headers: { location: "https://evil.example.com/trap" },
          })) as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: "redirect_refused" });

    await expect(
      fetchIbbiListingPage({
        maxBytes: 100,
        fetchFn: (async () => new Response(SAMPLE_HTML, { status: 200 })) as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: "response_too_large" });

    let hops = 0;
    const obs = await fetchIbbiListingPage({
      fetchFn: (async (url) => {
        hops += 1;
        if (hops === 1 && String(url) === IBBI_ENTRY_URL) {
          return new Response(null, {
            status: 301,
            headers: { location: "https://ibbi.gov.in/public-announcement?page=1" },
          });
        }
        return new Response(SAMPLE_HTML, { status: 200 });
      }) as typeof fetch,
    });
    expect(obs.parsedCount).toBe(3);
  });
});
