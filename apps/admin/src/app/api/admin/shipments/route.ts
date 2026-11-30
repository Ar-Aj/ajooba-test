import { cookies } from 'next/headers';
import { z } from 'zod';
import { apiUrl } from '@/lib/env';

const requestSchema = z.object({
  id: z.string().regex(/^[0-9a-f]{24}$/i),
  action: z.enum(['create', 'awb', 'pickup', 'manifest', 'refresh', 'cancel']),
  payload: z.unknown().optional(),
});

export async function POST(request: Request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return Response.json({ ok: false, error: { message: 'Expected JSON.' } }, { status: 415 });
  }

  const token = (await cookies()).get('ajooba_admin_token')?.value;
  if (!token) {
    return Response.json(
      { ok: false, error: { message: 'Sign in to continue.' } },
      { status: 401 },
    );
  }

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: { message: 'Invalid shipment action.' } },
      { status: 422 },
    );
  }

  const { id, action, payload } = parsed.data;
  const path = action === 'create' ? '/orders/' + id : '/' + id + '/' + action;
  try {
    const upstream = await fetch(apiUrl('/v1/admin/shipments' + path), {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload ?? {}),
      cache: 'no-store',
      // Carrier authentication and a booking may each require a provider request.
      signal: AbortSignal.timeout(48_000),
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch {
    return Response.json(
      {
        ok: false,
        error: { message: 'Shipment status could not be confirmed. Refresh before retrying.' },
      },
      { status: 503 },
    );
  }
}
