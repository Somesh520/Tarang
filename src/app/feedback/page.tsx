import type { Metadata } from "next";
import { FeedbackView } from "@/components/FeedbackView";

export const metadata: Metadata = {
  title: "Suggest & Report Bugs — Tarang",
  description: "Send feature suggestions or bug reports with screenshots directly to Somesh Tiwari.",
};

export default function FeedbackPage() {
  return (
    <div className="author-standalone-wrap">
      <div className="author-standalone-inner">
        <FeedbackView standalone />
      </div>
    </div>
  );
}
