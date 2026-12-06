import { useNavigate, useSearch } from "@tanstack/react-router";
import { PageHeader } from "../components/PageHeader";
import { AdminLiveQueue } from "../components/AdminLiveQueue";

/** The admin page is the live operator queue only: no sample data, in any mode. */
export function AdminPage() {
  const { section } = useSearch({ from: "/admin" });
  const navigate = useNavigate();
  return (
    <div className="page-container">
      <PageHeader eyebrow="ADMIN / DECISION CONSOLE" title="Keep the signal clean." />
      <AdminLiveQueue
        section={section}
        onSectionChange={(next) =>
          void navigate({ to: "/admin", search: next === "all" ? {} : { section: next }, replace: true })
        }
      />
    </div>
  );
}
