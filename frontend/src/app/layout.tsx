import type { Metadata } from "next";
// Self-hosted Inter and EB Garamond; sets --font-inter and --font-eb-garamond.
import "./fonts/fonts.css";
import "./globals.css";
import { Providers } from "@/app/components/providers";

export const metadata: Metadata = {
    metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"),
    title: "Placedon - Legal AI Platform",
    description:
        "AI-powered legal document analysis and contract review platform.",
    icons: {
        icon: [
            { url: "/placedon-mark.png", type: "image/png" },
        ],
        apple: "/placedon-mark.png",
    },
    openGraph: {
        type: "website",
        url: "/",
        siteName: "Placedon",
        title: "Placedon - Legal AI Platform",
        description:
            "AI-powered legal document analysis and contract review platform.",
        images: [
            {
                url: "/placedon-mark.png",
                width: 1024,
                height: 1024,
                alt: "Placedon",
            },
        ],
    },
    twitter: {
        card: "summary_large_image",
        title: "Placedon - Legal AI Platform",
        description:
            "AI-powered legal document analysis and contract review platform.",
        images: ["/placedon-mark.png"],
    },
};

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html lang="en">
            <body
                className="font-sans antialiased"
            >
                <Providers>{children}</Providers>
            </body>
        </html>
    );
}
