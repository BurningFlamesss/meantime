import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, desc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { NOTIFICATIONS, notificationReadSchema } from "@meantime/shared";
import { notifications } from "@meantime/shared/db";
import type { AppContext } from "../context.js";
import { requireAdvertiser, requireUser } from "../context.js";

type Owner = { column: typeof notifications.userId | typeof notifications.advertiserId; id: string };

/**
 * The same inbox for members (`/me/notifications`) and advertisers
 * (`/advertiser/notifications`). The recipient always comes from the bearer
 * token; a row belonging to anyone else is invisible and cannot be marked.
 */
export async function notificationRoutes(app: FastifyInstance, ctx: AppContext) {
  const memberOwner = (req: FastifyRequest, reply: FastifyReply): Owner | null => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    return auth?.userId ? { column: notifications.userId, id: auth.userId } : null;
  };
  const advertiserOwner = (req: FastifyRequest, reply: FastifyReply): Owner | null => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    return auth?.advertiserId ? { column: notifications.advertiserId, id: auth.advertiserId } : null;
  };

  const list = async (owner: Owner) => {
    const mine: SQL = eq(owner.column, owner.id);
    const [rows, [unread]] = await Promise.all([
      ctx.db
        .select({
          id: notifications.id,
          kind: notifications.kind,
          title: notifications.title,
          body: notifications.body,
          link: notifications.link,
          readAt: notifications.readAt,
          createdAt: notifications.createdAt,
        })
        .from(notifications)
        .where(mine)
        .orderBy(desc(notifications.createdAt))
        .limit(NOTIFICATIONS.PAGE_SIZE),
      ctx.db
        .select({ n: sql<number>`count(*)::int` })
        .from(notifications)
        .where(and(mine, isNull(notifications.readAt))),
    ]);
    return { notifications: rows, unread: unread?.n ?? 0 };
  };

  const markRead = async (owner: Owner, body: unknown) => {
    const input = notificationReadSchema.parse(body);
    const scope = and(
      eq(owner.column, owner.id),
      isNull(notifications.readAt),
      "ids" in input ? inArray(notifications.id, input.ids) : undefined,
    );
    const marked = await ctx.db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(scope)
      .returning({ id: notifications.id });
    const [unread] = await ctx.db
      .select({ n: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(owner.column, owner.id), isNull(notifications.readAt)));
    return { marked: marked.length, unread: unread?.n ?? 0 };
  };

  app.get("/me/notifications", async (req, reply) => {
    const owner = memberOwner(req, reply);
    if (!owner) return;
    return list(owner);
  });

  app.post("/me/notifications/read", async (req, reply) => {
    const owner = memberOwner(req, reply);
    if (!owner) return;
    return markRead(owner, req.body);
  });

  app.get("/advertiser/notifications", async (req, reply) => {
    const owner = advertiserOwner(req, reply);
    if (!owner) return;
    return list(owner);
  });

  app.post("/advertiser/notifications/read", async (req, reply) => {
    const owner = advertiserOwner(req, reply);
    if (!owner) return;
    return markRead(owner, req.body);
  });
}
