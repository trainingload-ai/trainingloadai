function notFoundResponse(includeBody: boolean) {
  return new Response(includeBody ? "Not Found" : null, {
    status: 404,
    headers: {
      "cache-control": "no-store",
    },
  });
}

export function GET() {
  return notFoundResponse(true);
}

export function HEAD() {
  return notFoundResponse(false);
}

export function POST() {
  return notFoundResponse(true);
}

export function PUT() {
  return notFoundResponse(true);
}

export function PATCH() {
  return notFoundResponse(true);
}

export function DELETE() {
  return notFoundResponse(true);
}

export function OPTIONS() {
  return notFoundResponse(false);
}
