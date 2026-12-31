import type { Metadata } from "next";
import { InstagramView } from "@/components/InstagramView";

export const metadata: Metadata = {
  title: "Instagram Reels Downloader — Tarang",
  description: "Paste any public Instagram Reel, Post, or TV link to view and download all available HD video and audio qualities.",
};

export default function InstagramPage() {
  return (
    <div className="author-standalone-wrap">
      <div className="author-standalone-inner">
        <InstagramView />
      </div>
    </div>
  );
}
