#!/usr/bin/env node

/**
 * Resolve the user-owned resume project used as the resume source.
 * Career-ops evaluates the frozen master text and never renders CV PDFs.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import yaml from 'js-yaml';
import { fileURLToPath } from 'url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const configuredConfigPath = process.env.CAREER_OPS_RESUME_CONFIG
  ? expandHome(process.env.CAREER_OPS_RESUME_CONFIG)
  : path.join(projectRoot, 'config', 'resume-source.yml');
const configPath = fs.existsSync(configuredConfigPath)
  ? configuredConfigPath
  : path.join(projectRoot, 'config', 'resume-source.example.yml');

function expandHome(value) {
  if (!value) return value;
  return value.replace(/^~(?=\/|$)/, os.homedir());
}

function loadResumeSource() {
  if (!fs.existsSync(configPath)) {
    throw new Error(`Resume source config not found: ${configPath}`);
  }

  const config = yaml.load(fs.readFileSync(configPath, 'utf8'));
  const configuredRoot = expandHome(config.project_root);
  const sourceRoot = path.isAbsolute(configuredRoot)
    ? configuredRoot
    : path.resolve(projectRoot, configuredRoot);
  const textPath = process.env.CAREER_OPS_MASTER_CV_TEXT
    ? expandHome(process.env.CAREER_OPS_MASTER_CV_TEXT)
    : path.join(sourceRoot, config.master.text);
  const pdfPath = process.env.CAREER_OPS_MASTER_CV_PDF
    ? expandHome(process.env.CAREER_OPS_MASTER_CV_PDF)
    : path.join(sourceRoot, config.master.pdf);

  return {
    provider: config.provider,
    projectRoot: sourceRoot,
    textPath,
    pdfPath,
    targeted: Object.fromEntries(
      Object.entries(config.targeted || {}).map(([name, relativePath]) => [
        name,
        path.join(sourceRoot, relativePath),
      ]),
    ),
    buildCommand: config.build_command,
    verifyCommand: config.verify_command,
  };
}

function readResumeText() {
  const source = loadResumeSource();
  if (!fs.existsSync(source.textPath)) {
    throw new Error(`Resume master text not found: ${source.textPath}`);
  }
  return { source, text: fs.readFileSync(source.textPath, 'utf8') };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  try {
    const source = loadResumeSource();
    console.log(JSON.stringify({
      ...source,
      textExists: fs.existsSync(source.textPath),
      pdfExists: fs.existsSync(source.pdfPath),
    }, null, 2));
  } catch (error) {
    console.error(`ERROR: ${error.message}`);
    process.exit(1);
  }
}

export { loadResumeSource, readResumeText };