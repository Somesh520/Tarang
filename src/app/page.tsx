"use client";

import React from "react";
import { TarangProvider, useTarang } from "@/context/TarangContext";
import { Sidebar } from "@/components/Sidebar";
import { Topbar } from "@/components/Topbar";
import { JamBanner } from "@/components/JamBanner";
import { ActiveView } from "@/components/Views";
import { PlayerBar } from "@/components/PlayerBar";
import { MobileTabBar } from "@/components/MobileTabBar";
import { LyricsStage } from "@/components/LyricsStage";
import { ModalsAndOverlays } from "@/components/ModalsAndOverlays";
import { LiveLounge } from "@/components/LiveLounge";
import { FeatureTour } from "@/components/FeatureTour";
import { QueueDrawer } from "@/components/QueueDrawer";
import { VibePet } from "@/components/VibePet";

function TarangShell() {
  const { mainRef, setScrolled, closePopover, setSidebarOpen, sidebarCollapsed } = useTarang();

  return (
    <>
      <div
        className={`app${sidebarCollapsed ? " sidebar-collapsed" : ""}`}
        id="app"
        onClick={(e) => {
          const target = e.target as HTMLElement;
          if (!target.closest("#sidebar") && !target.closest("#menuBtn")) {
            setSidebarOpen(false);
          }
        }}
      >
        <Sidebar />
        <main
          ref={mainRef}
          className="main"
          id="main"
          onScroll={(e) => {
            setScrolled((e.currentTarget as HTMLElement).scrollTop > 8);
            closePopover();
          }}
        >
          <Topbar />
          <JamBanner />
          <div className="view" id="view">
            <ActiveView />
          </div>
        </main>
        <PlayerBar />
        <MobileTabBar />
      </div>

      <LyricsStage />
      <LiveLounge />
      <QueueDrawer />
      <VibePet />
      <FeatureTour />
      <ModalsAndOverlays />
    </>
  );
}

export default function HomePage() {
  return (
    <TarangProvider>
      <TarangShell />
    </TarangProvider>
  );
}
