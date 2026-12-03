import type { Metadata } from "next";
import { SupportView } from "@/components/SupportView";

export const metadata: Metadata = {
  title: "Support Server Costs — Tarang",
  description: "If you enjoy Tarang, help support domain and hosting server costs with a voluntary Razorpay tip.",
};

export default function SupportPage() {
  return (
    <div className="author-standalone-wrap">
      <div className="author-standalone-inner">
        <SupportView standalone />
      </div>
    </div>
  );
}
