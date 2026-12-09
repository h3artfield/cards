import { IntakeJobReview } from "@/components/admin/IntakeJobReview";

export default async function IntakeJobPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  return <IntakeJobReview jobId={jobId} />;
}
