import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const PASSTHROUGH_HEADERS = [
  "x-used-fixture",
  "x-request-id",
  "x-secrets-redacted",
  "retry-after",
] as const;

export async function POST(request: NextRequest) {
  const backendBase = (
    process.env.BACKEND_API_URL ??
    process.env.NEXT_PUBLIC_API_URL ??
    "http://localhost:8000"
  ).replace(/\/+$/, "");

  const body = await request.text();
  const outboundHeaders: Record<string, string> = {
    "Content-Type": "application/json",
  };

  const requestId = request.headers.get("x-request-id");
  if (requestId) {
    outboundHeaders["X-Request-ID"] = requestId;
  }

  // Keep AUDIT_AUTH_TOKEN strictly server-side so it is never bundled into the browser.
  const authToken = process.env.AUDIT_AUTH_TOKEN?.trim();
  if (authToken) {
    outboundHeaders["X-API-Key"] = authToken;
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${backendBase}/audit`, {
      method: "POST",
      headers: outboundHeaders,
      body,
      cache: "no-store",
    });
  } catch {
    return NextResponse.json(
      { error: "backend_unreachable", detail: "Backend API is unreachable." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const responseText = await upstream.text();
  const responseHeaders = new Headers({
    "Content-Type": upstream.headers.get("content-type") ?? "application/json",
    "Cache-Control": "no-store",
  });
  for (const name of PASSTHROUGH_HEADERS) {
    const value = upstream.headers.get(name);
    if (value !== null) {
      responseHeaders.set(name, value);
    }
  }

  return new NextResponse(responseText, {
    status: upstream.status,
    headers: responseHeaders,
  });
}
