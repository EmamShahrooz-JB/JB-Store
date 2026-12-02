"use client";
// Last-resort boundary (root layout crashed): must render its own <html>/<body> and can't rely on app CSS.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="fa" dir="rtl">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", fontFamily: "Vazirmatn, Tahoma, sans-serif", background: "#f6f4fd", color: "#1c1642" }}>
        <main style={{ maxWidth: 440, padding: 24, textAlign: "center" }}>
          <div style={{ fontSize: 72, fontWeight: 900, color: "#6542f5", lineHeight: 1 }}>۵۰۰</div>
          <h1 style={{ fontSize: 22, margin: "16px 0 8px" }}>خطای غیرمنتظره در فروشگاه</h1>
          <p style={{ lineHeight: 2, color: "#6b6796" }}>مشکلی پیش آمد و در حال بررسی آن هستیم. لطفاً چند لحظهٔ دیگر دوباره تلاش کنید.</p>
          {error.digest && <p style={{ fontSize: 12, color: "#918eb5" }}>کد پیگیری: <span dir="ltr">{error.digest}</span></p>}
          <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 20 }}>
            <button onClick={reset} style={{ border: 0, borderRadius: 16, padding: "12px 22px", background: "#6542f5", color: "#fff", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>تلاش مجدد</button>
            <a href="/" style={{ borderRadius: 16, padding: "12px 22px", background: "#fff", color: "#1c1642", fontWeight: 700, textDecoration: "none", border: "1px solid #e0ddf0" }}>صفحه اصلی</a>
          </div>
        </main>
      </body>
    </html>
  );
}
