import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { detectMaterialKind, extractDocumentContent } from '../services/documentExtractor.js';
import { alixLoadBalancer } from '../services/loadBalancer.js';
import { buildN8nWorkflowBlueprint } from '../services/n8nBridge.js';

describe('ALIX Document Extractor & Load Balancer', () => {
  it('detects question banks vs narrative lecture notes accurately', () => {
    const questionBank = `
      Q1. What is the time complexity of binary search?
      A) O(n)
      B) O(log n)
      C) O(n log n)
      D) O(1)
      Answer: B

      Q2. Which data structure uses LIFO ordering?
      A) Queue
      B) Stack
      C) Heap
      D) Graph
      Answer: B
    `;
    const lectureNotes = `
      Distributed consensus allows a cluster of machines to agree on shared state despite failures.
      Raft separates consensus into leader election, log replication, and safety invariants.
    `;

    assert.strictEqual(detectMaterialKind(questionBank), 'question_bank');
    assert.strictEqual(detectMaterialKind(lectureNotes), 'lecture_notes');
  });

  it('extracts readable text from DOCX, PPTX, and XLSX binary buffers', async () => {
    // 1. Synthetic DOCX
    const docxZip = new JSZip();
    docxZip.file(
      'word/document.xml',
      `<w:document><w:body><w:p><w:r><w:t>Consensus ensures safety in distributed systems.</w:t></w:r></w:p></w:body></w:document>`
    );
    const docxBuf = await docxZip.generateAsync({ type: 'nodebuffer' });
    const docxRes = await extractDocumentContent('lecture.docx', docxBuf.toString('base64'));
    assert.strictEqual(docxRes.fileType, 'DOCX');
    assert.ok(docxRes.text.includes('Consensus ensures safety in distributed systems.'));

    // 2. Synthetic PPTX
    const pptxZip = new JSZip();
    pptxZip.file(
      'ppt/slides/slide1.xml',
      `<p:sld><a:p><a:r><a:t>Slide Title: CAP Theorem</a:t></a:r></a:p></p:sld>`
    );
    pptxZip.file(
      'ppt/slides/slide2.xml',
      `<p:sld><a:p><a:r><a:t>Partition Tolerance is mandatory in networks.</a:t></a:r></a:p></p:sld>`
    );
    const pptxBuf = await pptxZip.generateAsync({ type: 'nodebuffer' });
    const pptxRes = await extractDocumentContent('slides.pptx', pptxBuf.toString('base64'));
    assert.strictEqual(pptxRes.fileType, 'PPTX');
    assert.strictEqual(pptxRes.pageCount, 2);
    assert.ok(pptxRes.text.includes('[Slide 1]'));
    assert.ok(pptxRes.text.includes('[Slide 2]'));
    assert.ok(pptxRes.text.includes('Partition Tolerance is mandatory in networks.'));

    // 3. Synthetic XLSX
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['Concept', 'Definition'],
      ['Quorum', 'Majority of nodes agreeing on a write'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Concepts');
    const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    const xlsxRes = await extractDocumentContent('notes.xlsx', xlsxBuf.toString('base64'));
    assert.strictEqual(xlsxRes.fileType, 'XLSX');
    assert.ok(xlsxRes.text.includes('Majority of nodes agreeing on a write'));
  });

  it('distributes keys cleanly via round-robin and trips circuit breakers on 429', async () => {
    alixLoadBalancer.resetCircuits(true);
    alixLoadBalancer.setConfig({ strategy: 'round_robin', maxConcurrentAi: 8 });

    const keys = ['sk-or-v1-alpha1234567890', 'sk-or-v1-beta1234567890', 'sk-or-v1-gamma1234567890'];
    const first = alixLoadBalancer.selectKeyCandidates(keys)[0];
    const second = alixLoadBalancer.selectKeyCandidates(keys)[0];
    assert.notStrictEqual(first, second, 'Round-robin should rotate primary selected key');

    // Trip circuit breaker on a model with 429
    alixLoadBalancer.beginAttempt('google/gemini-2.5-flash-lite', keys[0]);
    alixLoadBalancer.recordFailure('google/gemini-2.5-flash-lite', keys[0], 429, 'Rate limit exceeded');

    const selectedModels = alixLoadBalancer.selectModelCandidates('google/gemini-2.5-flash-lite');
    assert.notStrictEqual(
      selectedModels[0],
      'google/gemini-2.5-flash-lite',
      'Circuit-broken model should be deprioritized behind healthy nodes'
    );

    const telemetry = alixLoadBalancer.getTelemetry(
      keys.map((k) => ({ key: k, source: 'pool' as const }))
    );
    assert.strictEqual(telemetry.keyPool.length, 3);
    const trippedModel = telemetry.modelNodes.find((m) => m.id === 'google/gemini-2.5-flash-lite');
    assert.strictEqual(trippedModel?.circuitState, 'open');
    assert.strictEqual(trippedModel?.avgLatencyMs, null);

    // Coalesce concurrent requests
    let execCount = 0;
    const [r1, r2] = await Promise.all([
      alixLoadBalancer.coalesce('same-job', async () => {
        execCount += 1;
        await new Promise((r) => setTimeout(r, 20));
        return 'ok';
      }),
      alixLoadBalancer.coalesce('same-job', async () => {
        execCount += 1;
        return 'ok';
      }),
    ]);
    assert.strictEqual(r1, 'ok');
    assert.strictEqual(r2, 'ok');
    assert.strictEqual(execCount, 1, 'Identical concurrent jobs must coalesce into 1 upstream call');

    alixLoadBalancer.resetCircuits(true);
  });

  it('hot-swaps deprecated models in live catalog and generates valid n8n workflow blueprint', () => {
    const swapped = alixLoadBalancer.replaceCatalogModel('x-ai/grok-4.6', 'x-ai/grok-4.3');
    assert.strictEqual(swapped, true);
    const catalogIds = alixLoadBalancer.getCatalog().map((m) => m.id);
    assert.ok(catalogIds.includes('x-ai/grok-4.3'));
    assert.ok(!catalogIds.includes('x-ai/grok-4.6'));
    // Restore original for isolation
    alixLoadBalancer.replaceCatalogModel('x-ai/grok-4.3', 'x-ai/grok-4.6');

    const blueprint = buildN8nWorkflowBlueprint('https://alix-realtime.onrender.com', 'test-secret-123');
    assert.strictEqual(blueprint.nodes.length, 4);
    assert.ok(JSON.stringify(blueprint).includes('https://alix-realtime.onrender.com/api/n8n/sync-models'));
    assert.ok(JSON.stringify(blueprint).includes('test-secret-123'));
  });
});
