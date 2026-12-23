import PageLayout from "../../components/layout/PageLayout";
import DailyCallSubmissionsReport from "./DailyCallSubmissionsReport";

export default function DailyCallSubmissionsReportPage() {
  return (
    <PageLayout
      title="Daily Call Submissions"
      subtitle="View submitted reports for any date. Admins can edit a submission; each change is written to the audit log."
    >
      <div className="card border-0 shadow-sm">
        <div className="card-body">
          <DailyCallSubmissionsReport />
        </div>
      </div>
    </PageLayout>
  );
}
