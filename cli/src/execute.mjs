import { describeStep, formatCommand } from './plan.mjs';
import { planMcpServersMerge, readTextIfExists, skillTargetState, writeJsonAtomic } from './config-files.mjs';

// Child processes inherit the terminal directly. Their output (including any
// OAuth prompts) never passes through this process, so nothing a host prints
// can be captured, logged, or echoed here.
async function runCommandStep(step, ctx, out) {
  out(`  $ ${formatCommand(step.command, step.args)}`);
  const result = await ctx.run(step.command, step.args);
  if (result.status === 0) return 'ok';
  const reason = result.error?.code === 'ENOENT'
    ? `${step.command} was not found on PATH`
    : `exited with ${result.status ?? result.signal ?? 'an error'}`;
  if (step.optional) {
    out(`  ! ${reason}; continuing. ${step.hint ?? ''}`.trimEnd());
    return 'warning';
  }
  out(`  x ${reason}.${step.hint ? ` ${step.hint}` : ''}`);
  return 'failed';
}

async function mergeStep(step, ctx, out) {
  // Re-read at execution time: the file may have changed since the plan.
  const merge = planMcpServersMerge(await readTextIfExists(step.file, ctx));
  const current = { ...step, preview: merge };
  if (merge.status === 'create' || merge.status === 'add') {
    await writeJsonAtomic(step.file, merge.next, ctx);
    out(`  ${describeStep(current)}: done`);
    return 'ok';
  }
  out(`  ${describeStep(current)}`);
  if (merge.status === 'invalid') return 'failed';
  return merge.status === 'conflict' ? 'warning' : 'ok';
}

async function skillStep(step, ctx, out) {
  const state = await skillTargetState(step.dest, ctx);
  const current = { ...step, preview: state };
  if (state === 'conflict') {
    out(`  ${describeStep(current)}`);
    return 'warning';
  }
  if (state === 'update') await ctx.fs.rm(step.dest, { recursive: true, force: true });
  await ctx.fs.mkdir(ctx.path.dirname(step.dest), { recursive: true });
  await ctx.fs.cp(step.source, step.dest, { recursive: true, errorOnExist: true, force: false });
  out(`  ${describeStep(current)}: done`);
  return 'ok';
}

export async function executePlan(plan, ctx) {
  const out = (line) => ctx.stdout.write(`${line}\n`);
  const results = [];
  for (const host of plan) {
    out(`${host.label} [${host.id}]`);
    let status = 'ok';
    for (const step of host.steps) {
      let outcome;
      try {
        if (step.kind === 'run') outcome = await runCommandStep(step, ctx, out);
        else if (step.kind === 'merge-mcp-json') outcome = await mergeStep(step, ctx, out);
        else if (step.kind === 'install-skill') outcome = await skillStep(step, ctx, out);
        else {
          out(`  ${describeStep(step)}`);
          outcome = 'ok';
        }
      } catch (error) {
        out(`  x ${error.code ?? 'error'}: ${error.message}`);
        outcome = 'failed';
      }
      if (outcome === 'warning' && status === 'ok') status = 'warning';
      if (outcome === 'failed') {
        status = 'failed';
        out('  Skipping the remaining steps for this host.');
        break;
      }
    }
    results.push({ id: host.id, label: host.label, status });
  }
  return results;
}
