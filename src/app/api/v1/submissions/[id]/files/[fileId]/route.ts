import { authedRoute } from "@/server/api/auth-route";
import { notAllowed } from "@/server/api/http";
import { unwrap } from "@/server/api/submissions";
import { removeFile } from "@/server/modules/contributions/uploads";

export const DELETE = authedRoute<{ id: string; fileId: string }>({ write: true }, async (_request, { actor, params }) => {
  unwrap(await removeFile(actor, params.id, params.fileId));
  return { status: 204 };
});

export const { GET, POST, PUT, PATCH } = notAllowed(["DELETE"]);
