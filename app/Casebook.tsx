"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  caseById,
  cases,
  categoryMeta,
  type CaseCategory,
} from "./cases";
import { caseNotes } from "./case-notes";
import { SITE_TITLE } from "./site-title";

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

type Workspace = {
  viewer: { name: string } | null;
  isOwner: boolean;
  answers: AnswerRow[];
  comments: CommentRow[];
  focus: number[];
};

type ViewMode = "all" | "focus";
type CategoryFilter = "all" | CaseCategory;

function formatDate(value: string) {
  const date = new Date(value.includes("Z") ? value : `${value}Z`);
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function answerState(content: string) {
  if (!content.trim()) return { label: "пусто", className: "empty" };
  return { label: "есть ответ", className: "ready" };
}

export function Casebook({ reviewOnly = false, signInUrl }: { reviewOnly?: boolean; signInUrl: string }) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [selectedId, setSelectedId] = useState(9);
  const [chosenView, setViewMode] = useState<ViewMode | null>(null);
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canEdit = Boolean(workspace?.isOwner && !reviewOnly);
  const viewMode = chosenView ?? (reviewOnly && workspace?.focus.length ? "focus" : "all");

  const loadWorkspace = useCallback(async () => {
    const response = await fetch(reviewOnly ? "/api/workspace?view=review" : "/api/workspace", { cache: "no-store" });
    const payload = (await response.json()) as Workspace & { error?: string };
    if (!response.ok) throw new Error(payload.error ?? "Не удалось загрузить данные");
    setWorkspace(payload);
  }, [reviewOnly]);

  useEffect(() => {
    loadWorkspace().catch((loadError: Error) => setError(loadError.message));
  }, [loadWorkspace]);

  const answers = useMemo(
    () => new Map(workspace?.answers.map((answer) => [answer.case_id, answer]) ?? []),
    [workspace],
  );

  const visibleCases = useMemo(
    () =>
      cases.filter((item) => {
        const inMode = viewMode === "all" || workspace?.focus.includes(item.id);
        const inCategory = category === "all" || item.category === category;
        return inMode && inCategory;
      }),
    [viewMode, category, workspace],
  );

  useEffect(() => {
    if (visibleCases.length && !visibleCases.some((item) => item.id === selectedId)) {
      setSelectedId(visibleCases[0].id);
      setEditing(false);
    }
  }, [visibleCases, selectedId]);

  const selectedCase = caseById.get(selectedId) ?? cases[0];
  const answer = answers.get(selectedCase.id);
  const draft = drafts[selectedId] ?? answer?.content ?? "";
  const commentBody = commentDrafts[selectedId] ?? "";
  const notes = caseNotes[selectedId];
  const caseComments =
    workspace?.comments.filter((comment) => comment.case_id === selectedCase.id) ?? [];
  const openComments = caseComments.filter((comment) => !comment.resolved_at);
  const answeredCount = workspace?.answers.filter((item) => item.content.trim()).length ?? 0;
  const allOpenComments =
    workspace?.comments.filter((comment) => !comment.resolved_at).length ?? 0;

  const focusCounts = useMemo(() => {
    const result = { legal: 0, analyst: 0, hustling: 0 };
    workspace?.focus.forEach((id) => {
      const item = caseById.get(id);
      if (item) result[item.category] += 1;
    });
    return result;
  }, [workspace]);

  const focusIsValid =
    workspace?.focus.length === 5 &&
    focusCounts.analyst === 3 &&
    focusCounts.legal === 1 &&
    focusCounts.hustling === 1;

  async function mutate(payload: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/workspace", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Не удалось сохранить");
      await loadWorkspace();
      return true;
    } catch (mutationError) {
      setError(
        mutationError instanceof Error ? mutationError.message : "Не удалось сохранить",
      );
      return false;
    } finally {
      setBusy(false);
    }
  }

  function beginEdit() {
    setEditing(true);
  }

  function navigateToCase(id: number) {
    setSelectedId(id);
    setEditing(false);
  }

  async function saveAnswer() {
    const ok = await mutate({
      action: "save_answer",
      caseId: selectedCase.id,
      content: draft,
    });
    if (ok) {
      setDrafts((current) => {
        const next = { ...current };
        delete next[selectedId];
        return next;
      });
      setEditing(false);
    }
  }

  async function submitComment(event: React.FormEvent) {
    event.preventDefault();
    if (!commentBody.trim()) return;
    const ok = await mutate({
      action: "add_comment",
      caseId: selectedCase.id,
      body: commentBody,
    });
    if (ok) setCommentDrafts((current) => ({ ...current, [selectedId]: "" }));
  }

  if (!workspace && !error) {
    return (
      <main className="loading-screen">
        <div className="loading-mark">15</div>
        <p>Загружаем кейсы…</p>
      </main>
    );
  }

  if (!workspace) {
    return (
      <main className="loading-screen error-screen">
        <div className="loading-mark">!</div>
        <p>{error}</p>
        <button onClick={() => location.reload()}>Повторить</button>
      </main>
    );
  }

  return (
    <main className="casebook-shell">
      <header className="masthead">
        <div className="brand-block">
          <div className="brand-kicker">FIELD NOTES / 2026</div>
          <h1>{SITE_TITLE}</h1>
          <p>15 кейсов · 5 для подробного разбора</p>
        </div>
        <div className="masthead-stats" aria-label="Прогресс">
          <div>
            <strong>{String(answeredCount).padStart(2, "0")}</strong>
            <span>ответов</span>
          </div>
          <div>
            <strong>{String(allOpenComments).padStart(2, "0")}</strong>
            <span>заметок</span>
          </div>
          <div className="identity-block">
            <span className="identity-dot" />
            <span>{canEdit ? "Режим автора" : "Режим рецензента"}</span>
            {workspace.viewer ? <small>{workspace.viewer.name}</small> : null}
            {canEdit ? (
              <a className="mode-link" href="/review" target="_blank" rel="noopener">Открыть как рецензент</a>
            ) : workspace.isOwner && reviewOnly ? (
              <a className="mode-link" href="/">Вернуться к редактированию</a>
            ) : !workspace.viewer && !reviewOnly ? (
              <a className="mode-link" href={signInUrl} target="_top">Войти в ChatGPT</a>
            ) : null}
          </div>
        </div>
      </header>

      <section className="control-strip">
        <div className="view-switch" aria-label="Режим просмотра">
          <button
            className={viewMode === "all" ? "active" : ""}
            aria-pressed={viewMode === "all"}
            onClick={() => { setViewMode("all"); setCategory("all"); }}
          >
            Все 15
          </button>
          <button
            className={viewMode === "focus" ? "active" : ""}
            aria-pressed={viewMode === "focus"}
            onClick={() => { setViewMode("focus"); setCategory("all"); }}
          >
            Фокусная пятёрка
          </button>
        </div>
        <div className="category-switch" aria-label="Категория кейса">
          <button
            className={category === "all" ? "active" : ""}
            onClick={() => setCategory("all")}
          >
            Все направления
          </button>
          {(Object.keys(categoryMeta) as CaseCategory[]).map((key) => (
            <button
              key={key}
              className={`${category === key ? "active" : ""} ${key}`}
              onClick={() => setCategory(key)}
            >
              {categoryMeta[key].short}
            </button>
          ))}
        </div>
        <div className={`focus-formula ${focusIsValid ? "valid" : ""}`}>
          <span>Фокус</span>
          <b>{focusCounts.analyst}/3</b> аналитика
          <i>+</i>
          <b>{focusCounts.legal}/1</b> юрист
          <i>+</i>
          <b>{focusCounts.hustling}/1</b> хастлинг
        </div>
      </section>

      {error ? (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button onClick={() => setError("")}>закрыть</button>
        </div>
      ) : null}

      <div className="workbench">
        <aside className="case-index">
          <div className="rail-heading">
            <span>INDEX</span>
            <b>{visibleCases.length}</b>
          </div>
          <nav aria-label="Список кейсов">
            {visibleCases.map((item) => {
              const state = answerState(answers.get(item.id)?.content ?? "");
              const commentCount = workspace.comments.filter(
                (comment) => comment.case_id === item.id && !comment.resolved_at,
              ).length;
              return (
                <button
                  key={item.id}
                  className={`case-link ${selectedId === item.id ? "active" : ""}`}
                  onClick={() => navigateToCase(item.id)}
                  aria-current={selectedId === item.id ? "true" : undefined}
                >
                  <span className={`case-number ${item.category}`}>
                    {String(item.id).padStart(2, "0")}
                  </span>
                  <span className="case-link-copy">
                    <b>{item.shortTitle}</b>
                    <small className={state.className}>{state.label}</small>
                  </span>
                  <span className="case-link-meta">
                    {workspace.focus.includes(item.id) ? "◆" : ""}
                    {commentCount ? <em>{commentCount}</em> : null}
                  </span>
                </button>
              );
            })}
          </nav>
          {!visibleCases.length ? (
            <div className="empty-filter">В этом фильтре пока нет кейсов.</div>
          ) : null}
          <div className="rail-legend">
            <span>◆ выбран в фокус</span>
            <span><i /> есть комментарии</span>
          </div>
        </aside>

        {visibleCases.length > 0 ? <article className="case-sheet">
          <div className="case-heading-row">
            <div>
              <span className={`category-label ${selectedCase.category}`}>
                {categoryMeta[selectedCase.category].label}
              </span>
              <div className="case-title-line">
                <span>{String(selectedCase.id).padStart(2, "0")}</span>
                <h2>{selectedCase.title}</h2>
              </div>
            </div>
            {canEdit ? <button
              className={`focus-button ${workspace.focus.includes(selectedCase.id) ? "selected" : ""}`}
              disabled={busy}
              aria-pressed={workspace.focus.includes(selectedCase.id)}
              onClick={() =>
                mutate({ action: "set_focus", caseId: selectedCase.id, selected: !workspace.focus.includes(selectedCase.id) })
              }
              title={
                "Добавить или убрать из фокусной пятёрки"
              }
            >
              <span>{workspace.focus.includes(selectedCase.id) ? "◆" : "◇"}</span>
              {workspace.focus.includes(selectedCase.id) ? "В фокусе" : "В фокус"}
            </button> : workspace.focus.includes(selectedCase.id) ? (
              <span className="focus-button selected">◆ В фокусе</span>
            ) : null}
          </div>

          <section className="question-block">
            <div className="section-label">ПОСТАНОВКА ЗАДАЧИ</div>
            <p>{selectedCase.question}</p>
            <ol className="subquestions">
              {notes.questions.map((question) => <li key={question}>{question}</li>)}
            </ol>
          </section>

          <section className="answer-block">
            <div className="answer-toolbar">
              <div>
                <span className="section-label">АВТОРСКИЙ ОТВЕТ</span>
                <span className={`answer-status ${answerState(answer?.content ?? "").className}`}>
                  {answerState(answer?.content ?? "").label}
                </span>
              </div>
              {canEdit && !editing ? (
                <button className="text-action" onClick={beginEdit}>
                  Редактировать
                </button>
              ) : null}
            </div>

            {editing ? (
              <div className="editor-wrap">
                <textarea
                  autoFocus
                  aria-label="Авторский ответ"
                  maxLength={60000}
                  value={draft}
                  onChange={(event) => setDrafts((current) => ({ ...current, [selectedId]: event.target.value }))}
                  placeholder="Внесите решение, расчёты, гипотезы и собственные мысли…"
                />
                <div className="editor-footer">
                  <span>Сохранённый ответ виден по публичной ссылке</span>
                  <div>
                    <button
                      className="secondary-action"
                      onClick={() => {
                        setDrafts((current) => {
                          const next = { ...current };
                          delete next[selectedId];
                          return next;
                        });
                        setEditing(false);
                      }}
                      disabled={busy}
                    >
                      Отмена
                    </button>
                    <button className="primary-action" onClick={saveAnswer} disabled={busy}>
                      {busy ? "Сохраняем…" : "Сохранить ответ"}
                    </button>
                  </div>
                </div>
              </div>
            ) : answer?.content ? (
              <div className="answer-copy">
                {answer.content}
                <div className="answer-updated">Обновлено {formatDate(answer.updated_at)}</div>
              </div>
            ) : (
              <button
                className="answer-placeholder"
                onClick={canEdit ? beginEdit : undefined}
                disabled={!canEdit}
              >
                <span>Свободное поле для решения</span>
                <p>
                  Здесь появятся тезис, расчёты, альтернативы, риски и конкретный план
                  действий.
                </p>
                {canEdit ? <b>Начать писать</b> : <b>Ответ готовится</b>}
              </button>
            )}
          </section>

          <section className="method-block">
            <div className="method-intro">
              <span className="section-label">АНАЛИТИЧЕСКАЯ РАМКА</span>
              <h3>Как мыслить над кейсом</h3>
              <p>{selectedCase.method}</p>
            </div>
            <div className="lens-grid">
              {selectedCase.lenses.map((lens, index) => (
                <div key={lens}>
                  <span>0{index + 1}</span>
                  <b>{lens}</b>
                </div>
              ))}
            </div>
            <details className="research-notes">
              <summary>Рабочий разбор</summary>
              <ol>{notes.steps.map((step) => <li key={step}>{step}</li>)}</ol>
            </details>
          </section>
        </article> : (
          <article className="case-sheet empty-sheet">
            <h2>{viewMode === "focus" && !workspace.focus.length ? "Фокусная пятёрка пока пуста" : "Нет кейсов в этой категории"}</h2>
            <p>{canEdit ? "Откройте кейс в общем списке и нажмите «В фокус». Можно выбрать три аналитических, один юридический и один кейс по хастлингу." : "Все задания доступны в общей библиотеке."}</p>
            <button type="button" className="primary-action" onClick={() => { setViewMode("all"); setCategory("all"); }}>Ко всем кейсам</button>
          </article>
        )}

        {visibleCases.length > 0 ? <aside className="review-margin">
          <div className="review-heading">
            <div>
              <span>REVIEW MARGIN</span>
              <h3>Заметки к ответу</h3>
            </div>
            <b>{openComments.length}</b>
          </div>

          <div className="comment-list">
            {caseComments.length ? (
              caseComments.map((comment, index) => (
                <article
                  key={comment.id}
                  className={`margin-note ${comment.resolved_at ? "resolved" : ""}`}
                >
                  <div className="note-number">{String(index + 1).padStart(2, "0")}</div>
                  <div className="note-meta">
                    <b>{comment.author_name}</b>
                    <time>{formatDate(comment.created_at)}</time>
                  </div>
                  <p>{comment.body}</p>
                  {canEdit ? (
                    <button
                      onClick={() =>
                        mutate({ action: "resolve_comment", commentId: comment.id })
                      }
                      disabled={busy}
                    >
                      {comment.resolved_at ? "Вернуть в работу" : "Отметить решённым"}
                    </button>
                  ) : null}
                </article>
              ))
            ) : (
              <div className="no-comments">
                <span>Поля чисты</span>
                <p>{canEdit ? "Здесь появятся комментарии рецензентов." : "Автор получит замечания к этому кейсу."}</p>
              </div>
            )}
          </div>

          {workspace.viewer ? <form className="comment-form" onSubmit={submitComment}>
            <label htmlFor="review-comment">Комментарий</label>
            <textarea
              id="review-comment"
              value={commentBody}
              onChange={(event) => setCommentDrafts((current) => ({ ...current, [selectedId]: event.target.value }))}
              placeholder="Что уточнить, проверить или усилить?"
              maxLength={3000}
            />
            <button className="comment-submit" disabled={busy || !commentBody.trim()}>
              {busy ? "Отправляем…" : "Оставить заметку"}
            </button>
          </form> : (
            <section className="comment-form sign-in-note" aria-label="Как оставить комментарий">
              <p>Войдите в ChatGPT, чтобы оставить заметку. Её увидите вы и автор досье.</p>
              <a className="comment-submit" href={signInUrl} target="_top">Войти и оставить заметку</a>
            </section>
          )}
        </aside> : null}
      </div>

      <footer className="casebook-footer">
        <span>ТЕСТОВОЕ ЗАДАНИЕ</span>
        <p>
          Все 15 кейсов остаются в библиотеке. Фокусная пятёрка — отдельный маршрут
          для финальной подачи.
        </p>
        <b>{focusIsValid ? "Формула 3 + 1 + 1 соблюдена" : "Проверьте формулу 3 + 1 + 1"}</b>
      </footer>
    </main>
  );
}
