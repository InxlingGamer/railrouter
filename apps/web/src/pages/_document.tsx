import { Head, Html, Main, NextScript } from "next/document";

// Apply the saved/system theme before first paint; keep this the first head script.
const themeScript = `(function(){var d=document.documentElement,t;try{t=localStorage.getItem("rr-theme")}catch(e){}if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";d.dataset.theme=t;function s(){var c=d.dataset.theme==="dark"?"#0a0c10":"#f4f5f7";document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.setAttribute("content",c)})}document.addEventListener("DOMContentLoaded",s);var o=new MutationObserver(s);o.observe(d,{attributes:true,attributeFilter:["data-theme"]});o.observe(document.head,{childList:true})})()`;

export default function Document() {
  return (
    <Html lang="en" suppressHydrationWarning>
      <Head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <meta name="theme-color" content="#f4f5f7" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#0a0c10" media="(prefers-color-scheme: dark)" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="icon" href="/icon.svg" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="RailRouter" />
        {/* "default" as in the build checked on an iPhone (2026-10-20): with nothing sticky or
            fixed at the top edge, iOS shows the page behind the status bar / Dynamic Island and picks a
            readable icon colour; "black-translucent" would force white icons (and a dark shade on iOS 26.1+). */}
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
      </Head>
      <body className="min-h-dvh">
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
