import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Upload, Check, Clock, X } from "lucide-react";
import { api } from "../lib/api";
import { Protected } from "../experience/Protected";
import { PageHeader } from "../experience/components/PageHeader";

export const Route = createFileRoute("/tasks")({
  head: () => ({ meta: [{ title: "Tasks | MeanTime" }] }),
  component: Tasks,
});

interface Task {
  id: string;
  taskType: string;
  postUrl: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
}

const PROOF_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_PROOF_BYTES = 5 * 1024 * 1024;

const TASK_TYPES = [
  { value: "x", label: "Share on X (Twitter)" },
  { value: "linkedin", label: "Share on LinkedIn" },
  { value: "reddit", label: "Post on Reddit" },
  { value: "chrome_web_store", label: "Chrome Web Store review" },
  { value: "other", label: "Other" },
];

function statusMeta(status: Task["status"]): { label: string; cls: string; Icon: typeof Check } {
  if (status === "approved") return { label: "Approved +$0.10", cls: "good", Icon: Check };
  if (status === "rejected") return { label: "Rejected", cls: "bad", Icon: X };
  return { label: "Pending review", cls: "warn", Icon: Clock };
}

function Tasks() {
  return (
    <Protected>
      <TasksBody />
    </Protected>
  );
}

function TasksBody() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [taskType, setTaskType] = useState("x");
  const [postUrl, setPostUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function refresh(): Promise<void> {
    const rows = await api<Task[]>("/tasks/mine").catch(() => []);
    setTasks(rows);
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!file) {
      setMessage("Please attach a screenshot.");
      return;
    }
    if (!PROOF_TYPES.includes(file.type)) {
      setMessage("Proofs must be PNG, JPEG, or WebP images.");
      return;
    }
    if (file.size > MAX_PROOF_BYTES) {
      setMessage("Proofs must be 5 MB or smaller.");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const { uploadUrl, key } = await api<{ uploadUrl: string; key: string }>(
        "/tasks/presign",
        { method: "POST", json: { contentType: file.type } },
      );
      const upload = await fetch(uploadUrl, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": file.type },
      });
      if (!upload.ok) throw new Error("Proof upload failed. Try a PNG, JPEG, or WebP under 5 MB.");
      await api("/tasks/submit", {
        method: "POST",
        json: { taskType, postUrl, screenshotKey: key },
      });
      setMessage("Submitted — your proof is queued for review.");
      setPostUrl("");
      setFile(null);
      await refresh();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Submission failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="EXTRA CREDIT / TASKS"
        title="Task center."
        description="Earn $0.10 per approved task. Every screenshot proof gets a human review."
      />
      <div className="task-layout">
      <form onSubmit={submit} className="task-form">
        <h2>Submit a task</h2>
        <div className="task-row">
          <label>
            <span className="auth-label">Task</span>
            <select value={taskType} onChange={(e) => setTaskType(e.target.value)}>
              {TASK_TYPES.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="auth-label">Post URL</span>
            <input type="url" required value={postUrl} onChange={(e) => setPostUrl(e.target.value)}
              placeholder="https://x.com/you/status/…" />
          </label>
        </div>
        <label className="task-file">
          <Upload size={14} />
          <span className="task-file-text">
            <span className="task-file-name">{file ? file.name : "Attach a screenshot proof"}</span>
            <span className="task-note">PNG, JPEG, or WebP · 5 MB max</span>
          </span>
          <input type="file" accept="image/png,image/jpeg,image/webp" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <div className="flex items-center gap-3">
          <button type="submit" disabled={busy} className="button primary">
            {busy ? "Uploading…" : "Submit for review"}
          </button>
          {message && <p className="task-note" role="status">{message}</p>}
        </div>
      </form>

      <section className="panel task-list">
        <div className="panel-header">
          <h2>My submissions</h2>
          <span className="mono">{tasks.length === 1 ? "1 TASK" : `${tasks.length} TASKS`}</span>
        </div>
        {tasks.length === 0 ? (
          <p>No submissions yet. Approved tasks credit $0.10 to your balance.</p>
        ) : (
          <table className="task-table">
            <thead>
              <tr>
                <th>Task</th>
                <th>Submitted</th>
                <th>Post URL</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((t) => {
                const meta = statusMeta(t.status);
                return (
                  <tr key={t.id}>
                    <td style={{ textTransform: "capitalize" }}>{t.taskType.replace("_", " ")}</td>
                    <td className="mono">{new Date(t.createdAt).toLocaleDateString()}</td>
                    <td>
                      <a href={t.postUrl} target="_blank" rel="noopener noreferrer">
                        {t.postUrl.replace(/^https?:\/\//, "").slice(0, 40)}
                      </a>
                    </td>
                    <td>
                      <span className={`task-status ${meta.cls}`}>
                        <meta.Icon size={11} />
                        {meta.label}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
      </div>
    </div>
  );
}
