import { FileText, Info } from 'lucide-react';
import { Panel, PanelBody, PanelHeader } from './ui';

/**
 * In-app CV generation is retired: POST /api/generate-cv is permanently 410.
 * CVs are produced by the external designer_cvs workflow configured in
 * config/resume-source.yml, and the resulting PDFs appear in Output Files.
 * This panel keeps the Generate tab layout intact without calling the dead
 * endpoint or presenting controls that do nothing.
 */
export function GenerateCVPanel() {
  return (
    <Panel className="h-full">
      <PanelHeader
        icon={<FileText className="h-3.5 w-3.5" />}
        title="Generate CV"
        eyebrow="Retired in-app · external workflow"
        tone="accent"
      />
      <PanelBody className="flex flex-col justify-center gap-3">
        <div className="flex items-start gap-3 rounded-md border border-border-primary/60 bg-bg-secondary/40 px-3 py-3">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" />
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-text-primary">CV generation moved out of the dashboard</p>
            <p className="text-[11px] leading-relaxed text-text-secondary">
              Build a targeted CV with the external designer_cvs suite referenced in
              <code className="mx-1 font-mono text-[10px] text-accent">config/resume-source.yml</code>,
              then place the PDF in <code className="font-mono text-[10px] text-accent">output/</code>.
              It will show up in Output Files below.
            </p>
          </div>
        </div>
      </PanelBody>
    </Panel>
  );
}
