export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <nav style={{ marginBottom: "20px" }}>
          <a href="/" style={{ marginRight: "10px" }}>Home</a>
          <a href="/dashboard" style={{ marginRight: "10px" }}>Dashboard</a>
          <a href="/classroom">Classroom</a>
        </nav>
        <main>{children}</main>
      </body>
    </html>
  );
}
