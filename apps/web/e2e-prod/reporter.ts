import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult } from '@playwright/test/reporter';
import type { Record as JourneyRecord } from './journeys.e2e';
import { searches, type Search } from './plan.ts';

interface Entry { title: string; status: string; search?: Search; record?: JourneyRecord; errors?: string[] }

/** Incremental reporting survives test failures and replacement workers; no CI changes. */
export default class JourneyReporter implements Reporter {
  private readonly startedAt = new Date().toISOString();
  private readonly entries = new Map<string, Entry>();
  private readonly errors: string[] = [];
  private output = '';
  private result = 'running';

  onBegin(config: FullConfig, suite: Suite): void {
    this.output = config.projects[0]!.outputDir;
    mkdirSync(this.output, { recursive: true });
    const plan = searches(Date.parse(process.env.C27_RUN_AT ?? this.startedAt));
    for (const test of suite.allTests()) {
      const search = plan.find((candidate) => test.title.startsWith(`${candidate.id}:`));
      this.entries.set(test.id, { title: test.title, status: 'pending', ...(search ? { search } : {}) });
    }
    this.save();
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const attachment = result.attachments.find((a) => a.name === 'journey-record');
    let record: JourneyRecord | undefined;
    if (attachment?.body || attachment?.path) {
      try { record = JSON.parse(attachment.body?.toString('utf8') ?? readFileSync(attachment.path!, 'utf8')) as JourneyRecord; }
      catch (error) { this.errors.push(`Bad journey attachment for ${test.title}: ${String(error)}`); }
    }
    this.entries.set(test.id, {
      ...this.entries.get(test.id),
      title: test.title, status: record?.status === 'skipped' ? 'skipped' : result.status,
      ...(record ? { record } : {}),
      errors: result.errors.map((error) => error.message ?? String(error)),
    });
    this.save();
  }

  onError(error: { message?: string }): void {
    this.errors.push(error.message ?? String(error));
    if (this.output) this.save();
  }

  onEnd(result: FullResult): void {
    this.result = result.status;
    this.save();
  }

  private save(): void {
    const entries = [...this.entries.values()];
    const records = entries.flatMap((entry) => entry.record ? [entry.record] : []);
    const counts = Object.fromEntries(['passed', 'failed', 'skipped', 'timedOut', 'interrupted', 'pending'].map((status) =>
      [status, entries.filter((entry) => entry.status === status).length]));
    const generations = [...new Set(records.flatMap((record) => [record.generation, ...record.observedGenerations]).filter(Boolean))];
    const text = (value: string) => value.replaceAll('\n', ' ').replaceAll('|', '\\|').replaceAll('`', "'");
    const lines = [
      '# RailRouter production journeys', '',
      `Started: ${this.startedAt}. Run status: ${this.result}.`, '',
      `Production generation(s), from ${'https://railrouter.app/data/manifest.json'}: ${generations.join(', ') || 'unavailable'}.`, '',
      `Listed: ${entries.length}. Passed: ${counts.passed}. Failed: ${counts.failed}. Skipped: ${counts.skipped}. Timed out: ${counts.timedOut}. Interrupted: ${counts.interrupted}. Pending: ${counts.pending}.`, '',
      `UI outcomes: ${records.filter((r) => r.outcome === 'cards').length} with cards; ${records.filter((r) => r.outcome === 'no-service').length} no service.`, '',
      `Observed first-card agencies: ${[...new Set(records.flatMap((r) => r.timeline?.agencies ?? []))].join(', ') || 'none'}.`,
      `Observed direct cards: ${records.flatMap((r) => r.cards).filter((c) => c.transfers === 0).length}; cards with at least two transfers: ${records.flatMap((r) => r.cards).filter((c) => c.transfers !== null && c.transfers >= 2).length}.`, '',
      '## Findings', '',
    ];
    const findings = records.flatMap((record) => record.findings.map((finding) =>
      `- [${record.search.id}](${record.search.url}) — ${text(finding.invariant)}${finding.card ? ` (card ${finding.card})` : ''}: ${text(finding.detail)}`));
    lines.push(...(findings.length ? findings : ['No recorded invariant failures.']), '', '## Skipped dates', '');
    const skips = records.filter((record) => record.status === 'skipped').map((record) =>
      `- [${record.search.id}](${record.search.url}) — ${record.search.date}: ${text(record.skippedReason ?? 'unspecified')}`);
    lines.push(...(skips.length ? skips : ['None.']), '', '## No-service observations', '');
    lines.push(...records.filter((r) => r.outcome === 'no-service').map((r) =>
      `- [${r.search.id}](${r.search.url})${r.search.expectNoService ? ' — expected disconnected rail pair' : ' — inspect current service if unexpected'}`));
    lines.push('', '## Runner errors / incomplete searches', '');
    lines.push(...this.errors.map((error) => `- ${text(error)}`));
    lines.push(...entries.filter((entry) => !entry.record || !['passed', 'failed', 'skipped'].includes(entry.status)).map((entry) =>
      `- ${entry.search ? `[${text(entry.title)}](${entry.search.url})` : text(entry.title)}: ${entry.status}. ${text(entry.errors?.join('; ') ?? '')}`));
    lines.push('', 'This is a read-only production diagnostic, not a CI gate. Every failure needs investigation; published service and generations change. JSON contains every search record and runner error.', '');
    const stem = join(this.output, this.startedAt.replaceAll(':', '-'));
    writeFileSync(`${stem}.json`, JSON.stringify({ startedAt: this.startedAt, result: this.result, counts, generations, entries, errors: this.errors }, null, 2));
    writeFileSync(`${stem}.md`, lines.join('\n'));
  }
}
