import type { AppProps } from "next/app";
import Head from "next/head";
import { Geist, Geist_Mono } from "next/font/google";
import "@/styles/globals.css";

const sans = Geist({ subsets: ["latin"], variable: "--font-geist-sans", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

const title = "RailRouter — NJ & NY train planner";
const description = "Exact multi-agency train connections across NJ Transit, Hudson-Bergen Light Rail, PATH, LIRR and the NYC Subway. Rail only.";

export default function WebApp({ Component, pageProps }: AppProps) {
  return (
    <>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <title>{title}</title>
        <meta name="description" content={description} key="description" />
        {/* Also marks railrouter.pages.dev as a duplicate for search engines. */}
        <link rel="canonical" href="https://railrouter.app" key="canonical" />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={description} />
        <meta property="og:url" content="https://railrouter.app" />
        <meta property="og:site_name" content="RailRouter" />
        <meta property="og:image" content="https://railrouter.app/og.png" />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta property="og:image:alt" content="RailRouter: every connection, exact to the minute. NJ Transit, PATH, LIRR, Subway, Light Rail." />
        <meta property="og:type" content="website" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={title} />
        <meta name="twitter:description" content={description} />
        <meta name="twitter:image" content="https://railrouter.app/og.png" />
        {/* Fonts must apply to body as well as the page, before hydration. */}
        <style>{`:root{--font-geist-sans:${sans.style.fontFamily};--font-geist-mono:${mono.style.fontFamily}}`}</style>
      </Head>
      <Component {...pageProps} />
    </>
  );
}
