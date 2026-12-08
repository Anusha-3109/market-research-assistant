import { FlowPreview } from "../flow-preview";
import { PreviewFrame } from "../preview-frame";

/** Local preview only: the Flow page, opened from the top bar of the start page. */
export default function FlowPage() {
  return (
    <PreviewFrame>
      <section className="space-y-4 pb-12 pt-4">
        <h1 className="text-xl font-medium">Flow</h1>
        <p className="text-sm text-muted-foreground">Two workflows. Markavi stops where you need to decide, and waits for your answer.</p>
        <FlowPreview />
      </section>
    </PreviewFrame>
  );
}
