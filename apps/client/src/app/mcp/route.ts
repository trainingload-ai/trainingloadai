import type { NextRequest } from "next/server";
import { handleMcpOptions, proxyMcpRequest } from "@/lib/mcp-bff-proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  return proxyMcpRequest(request, "/mcp");
}

export async function GET(request: NextRequest) {
  return proxyMcpRequest(request, "/mcp");
}

export async function DELETE(request: NextRequest) {
  return proxyMcpRequest(request, "/mcp");
}

export function OPTIONS(request: NextRequest) {
  return handleMcpOptions(request);
}
