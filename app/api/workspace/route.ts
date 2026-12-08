import { env } from "cloudflare:workers";
import { caseById, cases } from "../../cases";

type Viewer = {
  id: string;
  email: string;
  name: string;
};

type AnswerRow = {
  case_id: number;
  content: string;
  updated_at: string;
};

type CommentRow = {
  id: number;
  case_id: number;
  author_name: string;
  body: string;
  created_at: string;
  resolved_at: string | null;
};

function safeDecode(value: string | null) {
  if (!value) return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function getViewer(request: Request): Viewer | null {
  const url = new URL(request.url);
  const userId = request.headers.get("oai-authenticated-user-id");
  const email = request.headers.get("oai-authenticated-user-email");
  const encodedName = request.headers.get("oai-authenticated-user-full-name");
  const encoding = request.headers.get(
    "oai-authenticated-user-full-name-encoding",
  );
  const fullName =
    encoding === "percent-encoded-utf-8" ? safeDecode(encodedName) : null;

  if (userId && email) {
    return { id: userId, email, name: fullName?.trim() || "Рецензент" };
  }

  if (import.meta.env.DEV && (url.hostname === "localhost" || url.hostname === "127.0.0.1")) {
    return {
      id: "local-author",
      email: "author@local.preview",
      name: "Автор прототипа",
    };
  }

  return null;
}

async function getOwnerId(viewer: Viewer) {
  const db = env.DB;
  const existing = await db
    .prepare("SELECT value FROM settings WHERE key = 'owner_user_id'")
    .first<{ value: string }>();

  if (existing?.value) return existing.value;

  const ownerEmail = env.CASEBOOK_OWNER_EMAIL?.trim().toLowerCase();
  const matchesOwner = ownerEmail === viewer.email.toLowerCase();
  const isLocalAuthor = import.meta.env.DEV && viewer.id === "local-author";
  if (!matchesOwner && !isLocalAuthor) {
    return null;
  }

  await db
    .prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('owner_user_id', ?)")
    .bind(viewer.id)
    .run();

  const claimed = await db
    .prepare("SELECT value FROM settings WHERE key = 'owner_user_id'")
    .first<{ value: string }>();
  return claimed?.value ?? null;
}

function validCaseId(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 15;
}

export async function GET(request: Request) {
  const viewer = getViewer(request);
  const isOwner = viewer ? (await getOwnerId(viewer)) === viewer.id : false;
  const reviewMode = new URL(request.url).searchParams.get("view") === "review";
  const db = env.DB;
  const commentColumns = "id, case_id, author_name, body, created_at, resolved_at";
  const comments = !viewer
    ? Promise.resolve([])
    : isOwner && !reviewMode
      ? db.prepare(`SELECT ${commentColumns} FROM comments ORDER BY created_at, id`)
        .all<CommentRow>().then(({ results }) => results)
      : db.prepare(`SELECT ${commentColumns} FROM comments WHERE author_id = ? ORDER BY created_at, id`)
        .bind(viewer.id).all<CommentRow>().then(({ results }) => results);
  const [answersResult, commentRows, focusResult] = await Promise.all([
    db
      .prepare(
        "SELECT case_id, content, updated_at FROM answers ORDER BY case_id",
      )
      .all<AnswerRow>(),
    comments,
    db
      .prepare("SELECT case_id FROM focus_cases ORDER BY case_id")
      .all<{ case_id: number }>(),
  ]);

  return Response.json({
    viewer: viewer ? { name: isOwner && viewer.name === "Рецензент" ? "Автор" : viewer.name } : null,
    isOwner,
    answers: answersResult.results,
    comments: commentRows,
    focus: focusResult.results.map((row) => row.case_id),
  }, { headers: { "cache-control": "private, no-store" } });
}

export async function PATCH(request: Request) {
  const viewer = getViewer(request);
  if (!viewer) {
    return Response.json({ error: "Требуется авторизация" }, { status: 401 });
  }

  if (request.headers.get("content-type")?.split(";", 1)[0].trim() !== "application/json") {
    return Response.json({ error: "Поддерживается только JSON" }, { status: 415 });
  }

  const payload = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!payload || Array.isArray(payload) || typeof payload !== "object") {
    return Response.json({ error: "Некорректный запрос" }, { status: 400 });
  }
  const ownerId = await getOwnerId(viewer);
  const isOwner = ownerId === viewer.id;
  const action = payload.action;
  const db = env.DB;

  if (action === "save_answer") {
    if (!isOwner) {
      return Response.json(
        { error: "Редактировать ответы может только автор" },
        { status: 403 },
      );
    }
    if (!validCaseId(payload.caseId)) {
      return Response.json({ error: "Некорректный кейс" }, { status: 400 });
    }
    const content = payload.content;
    if (typeof content !== "string" || content.length > 60000) {
      return Response.json({ error: "Ответ слишком длинный" }, { status: 400 });
    }

    await db
      .prepare(
        `INSERT INTO answers (case_id, content, updated_by, updated_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(case_id) DO UPDATE SET
           content = excluded.content,
           updated_by = excluded.updated_by,
           updated_at = CURRENT_TIMESTAMP`,
      )
      .bind(payload.caseId, content.trim(), viewer.id)
      .run();
    return Response.json({ ok: true });
  }

  if (action === "set_focus") {
    if (!isOwner) {
      return Response.json(
        { error: "Менять фокусную пятёрку может только автор" },
        { status: 403 },
      );
    }
    if (!validCaseId(payload.caseId) || typeof payload.selected !== "boolean") {
      return Response.json({ error: "Некорректный кейс" }, { status: 400 });
    }

    if (!payload.selected) {
      await db
        .prepare("DELETE FROM focus_cases WHERE case_id = ?")
        .bind(payload.caseId)
        .run();
    } else {
      const category = caseById.get(payload.caseId)!.category;
      const ids = cases.filter((item) => item.category === category).map((item) => item.id);
      const capacity = category === "analyst" ? 3 : 1;
      const result = await db
        .prepare(`INSERT OR IGNORE INTO focus_cases (case_id)
          SELECT ? WHERE (SELECT COUNT(*) FROM focus_cases
          WHERE case_id IN (${ids.map(() => "?").join(",")})) < ?`)
        .bind(payload.caseId, ...ids, capacity)
        .run();
      const alreadySelected = result.meta.changes === 0 && await db
        .prepare("SELECT case_id FROM focus_cases WHERE case_id = ?")
        .bind(payload.caseId)
        .first();
      if (result.meta.changes === 0 && !alreadySelected) {
        return Response.json(
          { error: "Квота по этому направлению заполнена. Сначала уберите один выбранный кейс." },
          { status: 409 },
        );
      }
    }
    return Response.json({ ok: true });
  }

  if (action === "add_comment") {
    if (!validCaseId(payload.caseId)) {
      return Response.json({ error: "Некорректный кейс" }, { status: 400 });
    }
    const body = typeof payload.body === "string" ? payload.body.trim() : "";
    const authorName = viewer.name.slice(0, 160);
    if (!body || body.length > 3000) {
      return Response.json(
        { error: "Комментарий должен содержать от 1 до 3000 символов" },
        { status: 400 },
      );
    }

    await db
      .prepare(
        `INSERT INTO comments (case_id, author_id, author_name, body)
         VALUES (?, ?, ?, ?)`,
      )
      .bind(payload.caseId, viewer.id, authorName, body)
      .run();
    return Response.json({ ok: true });
  }

  if (action === "resolve_comment") {
    if (!isOwner) {
      return Response.json(
        { error: "Закрывать комментарии может только автор" },
        { status: 403 },
      );
    }
    const commentId = Number(payload.commentId);
    if (!Number.isInteger(commentId) || commentId <= 0) {
      return Response.json({ error: "Некорректный комментарий" }, { status: 400 });
    }
    await db
      .prepare(
        `UPDATE comments
         SET resolved_at = CASE WHEN resolved_at IS NULL THEN CURRENT_TIMESTAMP ELSE NULL END
         WHERE id = ?`,
      )
      .bind(commentId)
      .run();
    return Response.json({ ok: true });
  }

  return Response.json({ error: "Неизвестное действие" }, { status: 400 });
}
