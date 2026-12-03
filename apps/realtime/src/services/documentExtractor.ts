import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { extractText, inspectPages } from 'unpdf';

export interface ExtractedDocumentResult {
  text: string;
  fileType: string;
  pageCount: number;
  wordCount: number;
  charCount: number;
  detectedContentType: 'question_bank' | 'lecture_notes';
  warnings: string[];
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Heuristically detects whether extracted text is already an MCQ/worksheet bank
 * versus narrative lecture notes / textbook material.
 */
export function detectMaterialKind(text: string): 'question_bank' | 'lecture_notes' {
  const questionMarkers = (
    text.match(/^\s*(?:Q\.?\s*\d+[.):\]]?|\d+\s*[.)\]])\s+.+(?:\?|:|_{2,})/gim) || []
  ).length;
  const optionMarkers = (
    text.match(/^\s*(?:[A-Da-d]\s*[.)\]]|\([A-Da-d]\))\s+/gm) || []
  ).length;
  const answerMarkers = (
    text.match(/(?:answer|ans|correct)\s*[:\-]\s*[A-Da-d1-4]/gi) || []
  ).length;

  if ((questionMarkers >= 2 && (optionMarkers >= 4 || answerMarkers >= 2)) || optionMarkers >= 8) {
    return 'question_bank';
  }
  return 'lecture_notes';
}

function extractXmlParagraphs(xml: string, paragraphTagRegex: RegExp, textRunTagRegex: RegExp): string {
  const lines: string[] = [];
  const paragraphs = xml.match(paragraphTagRegex) || [];

  for (const para of paragraphs) {
    const runs: string[] = [];
    let match: RegExpExecArray | null;
    const regex = new RegExp(textRunTagRegex.source, 'g');
    while ((match = regex.exec(para)) !== null) {
      if (match[1]) runs.push(decodeXmlEntities(match[1]));
    }
    const line = runs.join('').trim();
    if (line) lines.push(line);
  }

  return lines.join('\n');
}

async function extractPdfText(buffer: Buffer): Promise<{ text: string; pageCount: number; warnings: string[] }> {
  const warnings: string[] = [];
  const uint8 = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);

  const result = await extractText(uint8, { mergePages: false });
  const pages = Array.isArray(result.text) ? result.text : [String(result.text || '')];
  const totalPages = result.totalPages || pages.length;

  const formattedPages = pages
    .map((pageText, idx) => {
      const cleaned = normalizeExtractedText(pageText);
      return cleaned ? `[Page ${idx + 1}]\n${cleaned}` : '';
    })
    .filter(Boolean);

  const combined = formattedPages.join('\n\n');

  if (combined.replace(/\[Page \d+\]/g, '').trim().length < 40) {
    try {
      const inspection = await inspectPages(uint8);
      const imageHeavyPages = inspection.pages.filter((p) => p.imageCount > 0 && p.textLength < 20).length;
      if (imageHeavyPages > 0) {
        warnings.push(
          'This PDF appears to be scanned/image-based with very little embedded text. For best accuracy, run OCR or paste the lecture text directly.'
        );
      }
    } catch {
      warnings.push('Very little selectable text was found in this PDF.');
    }
  }

  return { text: combined, pageCount: totalPages, warnings };
}

async function extractDocxText(buffer: Buffer): Promise<{ text: string; pageCount: number; warnings: string[] }> {
  const zip = await JSZip.loadAsync(buffer);
  const warnings: string[] = [];
  const sections: string[] = [];

  const mainDoc = zip.file('word/document.xml');
  if (!mainDoc) {
    throw new Error('Invalid .docx file: missing word/document.xml');
  }

  const docXml = await mainDoc.async('string');
  const mainText = extractXmlParagraphs(docXml, /<w:p\b[\s\S]*?<\/w:p>/g, /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g);
  if (mainText) sections.push(mainText);

  // Also include footnotes or comments if present and concise
  const footnotesFile = zip.file('word/footnotes.xml');
  if (footnotesFile) {
    const fnXml = await footnotesFile.async('string');
    const fnText = extractXmlParagraphs(fnXml, /<w:p\b[\s\S]*?<\/w:p>/g, /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g);
    if (fnText) sections.push(`[Footnotes]\n${fnText}`);
  }

  const combined = normalizeExtractedText(sections.join('\n\n'));
  const approxPages = Math.max(1, Math.ceil(combined.split(/\s+/).length / 450));
  if (!combined) {
    warnings.push('No readable text paragraphs found inside the Word document.');
  }

  return { text: combined, pageCount: approxPages, warnings };
}

async function extractPptxText(buffer: Buffer): Promise<{ text: string; pageCount: number; warnings: string[] }> {
  const zip = await JSZip.loadAsync(buffer);
  const warnings: string[] = [];

  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const numA = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      const numB = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      return numA - numB;
    });

  if (slideFiles.length === 0) {
    throw new Error('Invalid .pptx file: no slides found');
  }

  const slideTexts: string[] = [];

  for (const slidePath of slideFiles) {
    const slideNum = slidePath.match(/slide(\d+)\.xml/i)?.[1] || '?';
    const xml = await zip.file(slidePath)!.async('string');
    const text = extractXmlParagraphs(xml, /<a:p\b[\s\S]*?<\/a:p>/g, /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g);

    // Check speaker notes for additional instructor context
    const notesPath = `ppt/notesSlides/notesSlide${slideNum}.xml`;
    let notesText = '';
    if (zip.file(notesPath)) {
      const notesXml = await zip.file(notesPath)!.async('string');
      const extractedNotes = extractXmlParagraphs(
        notesXml,
        /<a:p\b[\s\S]*?<\/a:p>/g,
        /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g
      );
      if (extractedNotes && !/^\d+$/.test(extractedNotes.trim())) {
        notesText = `\n[Speaker Notes]: ${extractedNotes}`;
      }
    }

    if (text || notesText) {
      slideTexts.push(`[Slide ${slideNum}]\n${text}${notesText}`.trim());
    }
  }

  const combined = normalizeExtractedText(slideTexts.join('\n\n'));
  if (!combined) {
    warnings.push('No text found in PowerPoint slides (slides may consist solely of embedded images).');
  }

  return { text: combined, pageCount: slideFiles.length, warnings };
}

function extractSpreadsheetText(buffer: Buffer): { text: string; pageCount: number; warnings: string[] } {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sections: string[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false }).trim();
    if (csv) {
      sections.push(`[Sheet: ${sheetName}]\n${csv}`);
    }
  }

  return {
    text: normalizeExtractedText(sections.join('\n\n')),
    pageCount: Math.max(1, workbook.SheetNames.length),
    warnings: [],
  };
}

/**
 * Extracts clean normalized text from uploaded study materials (PDF, DOCX, PPTX, XLSX, CSV, TXT, MD).
 */
export async function extractDocumentContent(fileName: string, base64Content: string): Promise<ExtractedDocumentResult> {
  const cleanName = (fileName || 'document.txt').trim();
  const ext = cleanName.split('.').pop()?.toLowerCase() || 'txt';

  // Strip optional data URI prefix if sent by FileReader.readAsDataURL
  const base64Payload = base64Content.includes(',') ? base64Content.split(',')[1] : base64Content;
  const buffer = Buffer.from(base64Payload, 'base64');

  if (buffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }

  let extracted = { text: '', pageCount: 1, warnings: [] as string[] };

  if (ext === 'pdf') {
    extracted = await extractPdfText(buffer);
  } else if (ext === 'docx') {
    extracted = await extractDocxText(buffer);
  } else if (ext === 'pptx') {
    extracted = await extractPptxText(buffer);
  } else if (ext === 'xlsx' || ext === 'xls') {
    extracted = extractSpreadsheetText(buffer);
  } else {
    extracted = {
      text: normalizeExtractedText(buffer.toString('utf-8')),
      pageCount: 1,
      warnings: [],
    };
  }

  const wordCount = extracted.text ? extracted.text.split(/\s+/).filter(Boolean).length : 0;

  return {
    text: extracted.text,
    fileType: ext.toUpperCase(),
    pageCount: extracted.pageCount,
    wordCount,
    charCount: extracted.text.length,
    detectedContentType: detectMaterialKind(extracted.text),
    warnings: extracted.warnings,
  };
}
