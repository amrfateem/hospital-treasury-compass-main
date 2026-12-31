export function renderErrorPage(): string {
  return `<!doctype html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="utf-8" />
    <title>تعذّر تحميل الصفحة | مستشفى الرحمة التخصصي</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      :root { color-scheme: light; }
      body { font: 15px/1.7 "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif; background: oklch(0.975 0.007 235); color: oklch(0.24 0.035 255); display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 1.5rem; }
      .card { max-width: 30rem; width: 100%; text-align: center; padding: 2.25rem 2rem; background: oklch(1 0 0); border: 1px solid oklch(0.915 0.011 240); border-radius: 1rem; box-shadow: 0 10px 28px -16px oklch(0.3 0.06 230 / 0.22); }
      .mark { width: 3.25rem; height: 3.25rem; margin: 0 auto 1rem; border-radius: 0.9rem; background: oklch(0.95 0.03 205); color: oklch(0.4 0.1 225); display: grid; place-items: center; font-size: 1.7rem; font-weight: 800; }
      h1 { font-size: 1.35rem; margin: 0 0 0.5rem; }
      p { color: oklch(0.52 0.028 252); margin: 0 0 1.5rem; }
      .actions { display: flex; gap: 0.6rem; justify-content: center; flex-wrap: wrap; }
      a, button { padding: 0.55rem 1.1rem; border-radius: 0.55rem; font: inherit; font-weight: 600; cursor: pointer; text-decoration: none; border: 1px solid transparent; }
      a:focus-visible, button:focus-visible { outline: 2px solid oklch(0.6 0.12 205); outline-offset: 2px; }
      .primary { background: oklch(0.53 0.12 208); color: oklch(0.99 0.005 210); }
      .secondary { background: oklch(1 0 0); color: oklch(0.24 0.035 255); border-color: oklch(0.885 0.014 240); }
      @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
    </style>
  </head>
  <body>
    <main class="card">
      <div class="mark" aria-hidden="true">+</div>
      <h1>تعذّر تحميل الصفحة</h1>
      <p>حدث خطأ غير متوقع أثناء تجهيز الصفحة. يمكنك المحاولة مرة أخرى أو الرجوع إلى الصفحة الرئيسية.</p>
      <div class="actions">
        <button class="primary" onclick="location.reload()">إعادة المحاولة</button>
        <a class="secondary" href="/">الصفحة الرئيسية</a>
      </div>
    </main>
  </body>
</html>`;
}
