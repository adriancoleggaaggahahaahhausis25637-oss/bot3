// uploader.js
const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');

async function uploadToCatbox(path) {
  const data = new FormData();
  data.append('reqtype', 'fileupload');      // Catbox file upload
  data.append('userhash', '');               // optional
  data.append('fileToUpload', fs.createReadStream(path));

  const res = await axios.post('https://catbox.moe/user/api.php', data, {
    headers: data.getHeaders(),
    maxBodyLength: Infinity,
    timeout: 20000
  });

  const url = String(res.data || '').trim();
  if (!/^https?:\/\//i.test(url)) throw new Error('Catbox: invalid response');
  return { url };
}

async function uploadToGofile(path) {
  // Per docs: POST https://upload.gofile.io/uploadfile
  const data = new FormData();
  data.append('file', fs.createReadStream(path));

  const res = await axios.post('https://upload.gofile.io/uploadfile', data, {
    headers: data.getHeaders(),
    maxBodyLength: Infinity,
    timeout: 20000
  });

  if (res.data && res.data.status === 'ok' && res.data.data && res.data.data.downloadPage) {
    return { url: res.data.data.downloadPage };
  }
  throw new Error('GoFile: unexpected response');
}

async function uploadToUguu(path) {
  // Per docs: POST files[] to https://uguu.se/upload (JSON by default)
  const data = new FormData();
  data.append('files[]', fs.createReadStream(path));

  const res = await axios.post('https://uguu.se/upload', data, {
    headers: data.getHeaders(),
    maxBodyLength: Infinity,
    timeout: 20000
  });

  // Uguu returns an array of file objects: [{ name, url, size, ... }]
  if (Array.isArray(res.data) && res.data[0] && res.data[0].url) {
    return { url: res.data[0].url };
  }
  throw new Error('Uguu: unexpected response');
}

/**
 * Drop-in replacement for your old catbox(path) function:
 * - Tries Catbox first
 * - Falls back to GoFile, then Uguu
 * Returns: { url: "https://..." }
 */
async function uploadFile(path) {
  if (!fs.existsSync(path)) throw new Error(`File not found: ${path}`);

  try { return await uploadToCatbox(path); } 
  catch (_) { /* fall through */ }

  try { return await uploadToGofile(path); } 
  catch (_) { /* fall through */ }

  try { 
    // Note: Uguu files expire (temporary host). Use as last resort.
    return await uploadToUguu(path); 
  } catch (_) {}

  throw new Error('All upload services failed (Catbox, GoFile, Uguu)');
}

module.exports = { uploadFile };
