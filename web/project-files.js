import { html } from './dom.js';
import { bindDrafts } from './drafts.js';
import { exportFigure } from './export.js';
import { emptyFigure, maxProjectBytes, readFigure } from './model.js';

const $ = selector => document.querySelector(selector);

function fileStem(name) {
  const cleaned = name.trim().replace(/(?:\.json)+$/i, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/[. ]+$/, '');
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(cleaned) ? '_' + cleaned : cleaned;
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = html('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function bindProjectFiles({ getFigure, changeProject, showStatus }) {
  const saveDialog = $('#save-dialog');
  const projectName = $('#project-name');
  let projectTitle = '';
  let saved = JSON.stringify(getFigure());
  const drafts = bindDrafts({
    current: currentDraft,
    restore: (figure, name) => replaceProject(figure, name, true),
  });

  function currentDraft() {
    const source = JSON.stringify(getFigure());
    return { name: projectTitle, source: source === saved ? null : source };
  }

  function updateDirtyIndicator() {
    const draft = currentDraft();
    $('#dirty').hidden = !draft.source;
    drafts.update(draft);
  }

  function replaceProject(figure, name, recovered = false) {
    if (currentDraft().source && !window.confirm('Discard your unsaved changes?')) return false;
    drafts.clear();
    projectTitle = name;
    saved = recovered ? null : JSON.stringify(figure);
    changeProject(figure);
    return true;
  }

  function openSaveDialog() {
    if (saveDialog.open) return;
    projectName.setCustomValidity('');
    projectName.value = projectTitle;
    saveDialog.showModal();
    projectName.select();
  }

  function saveProject(event) {
    event.preventDefault();
    const name = fileStem(projectName.value);
    if (!name) {
      projectName.setCustomValidity('Enter a file name.');
      projectName.reportValidity();
      return;
    }
    const filename = `${name}.json`;
    download(new Blob([JSON.stringify(getFigure(), null, 2) + '\n'], { type: 'application/json' }), filename);
    projectTitle = name;
    saved = JSON.stringify(getFigure());
    saveDialog.close();
    updateDirtyIndicator();
    showStatus(`Downloaded ${filename}`);
  }

  async function exportFile(kind) {
    $('#export-menu').open = false;
    const filename = `${fileStem(projectTitle || 'Untitled schematic') || 'schemhek'}.${kind}`;
    if (kind === 'pdf') showStatus('Preparing PDF…');
    const file = await exportFigure(getFigure(), kind, filename);
    if (file) {
      download(file, filename);
      showStatus(`Downloaded ${filename}`);
    } else {
      showStatus('Choose Save as PDF in the print dialog.');
    }
  }

  function reportExportError(kind, error) {
    const message = error.message || 'Export failed.';
    if (kind === 'tex') {
      $('#tex-export-message').textContent = message;
      $('#tex-export-dialog').showModal();
    } else showStatus(message);
  }

  $('#file-input').addEventListener('change', async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > maxProjectBytes) {
      showStatus('Project files must be 5 MiB or smaller.');
      return;
    }
    try {
      const figure = readFigure(await file.text());
      if (replaceProject(figure, file.name.replace(/\.json$/i, ''))) {
        showStatus(`Opened ${file.name}`);
      }
    } catch (error) {
      showStatus(error.message || 'Could not open the project.');
    }
  });

  for (const button of document.querySelectorAll('[data-export]')) {
    const kind = button.dataset.export;
    if (kind === 'svgz') button.hidden = !window.CompressionStream;
    button.addEventListener('click', () => exportFile(kind).catch(error => reportExportError(kind, error)));
  }
  $('#new-file').addEventListener('click', () => replaceProject(emptyFigure(), ''));
  $('#open-file').addEventListener('click', () => $('#file-input').click());
  $('#save-file').addEventListener('click', openSaveDialog);
  $('#save-project-form').addEventListener('submit', saveProject);
  $('#cancel-save').addEventListener('click', () => saveDialog.close());
  projectName.addEventListener('input', () => projectName.setCustomValidity(''));
  window.addEventListener('beforeunload', event => {
    if (currentDraft().source) {
      event.preventDefault();
      event.returnValue = '';
    }
  });

  return { openSaveDialog, updateDirtyIndicator };
}
