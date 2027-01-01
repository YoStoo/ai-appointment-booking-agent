import { DemoStudio } from "@/components/DemoStudio";

export default function Home() {
  return (
    <main className="site-shell demo-page">
      <header className="demo-intro">
        <p className="eyebrow">Portfolio demo</p>
        <h1>AI Appointment Booking Agent</h1>
        <p>
          An AI assistant that books appointments for a small business by text or phone. This page is a
          simulator. No real texts or calls are sent.
        </p>
      </header>
      <DemoStudio />
    </main>
  );
}
