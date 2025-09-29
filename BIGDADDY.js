/* PhistarBotInc - Complete WhatsApp Bot with Dropbox Session Backup */
const fs = require('fs');
const path = require('path');
const {
    default: makeWASocket,
    useMultiFileAuthState,
    DisconnectReason,
    makeCacheableSignalKeyStore,
    fetchLatestBaileysVersion,
    Browsers,
    downloadContentFromMessage,
    getContentType,
    jidDecode,
    proto
} = require('baileys-x');
const { Boom } = require('@hapi/boom');
const pino = require('pino');
const NodeCache = require('node-cache');
const FileType = require('file-type');
const yargs = require('yargs/yargs');
const https = require('https');
const { parsePhoneNumber } = require('libphonenumber-js');
const PhoneNumber = require('awesome-phonenumber');
const BigDaddyHandler = require("./Backend.js");
const axios = require('axios');
const _ = require('lodash');
const os = require('os');
const util = require('util');
const FormData = require('form-data');
const chalk = require('chalk');
const moment = require('moment-timezone');
const speed = require('performance-now');
const ms = require('ms');
const yts = require("yt-search");
const fetch = require('node-fetch');
const readline = require("readline");
const { exec, spawn, execSync } = require("child_process");
const ffmpeg = require('fluent-ffmpeg');
const execPromise = util.promisify(require('child_process').exec);
const { performance } = require('perf_hooks');
const more = String.fromCharCode(8206);
const cheerio = require('cheerio');

// ==================== DROPBOX SESSION MANAGEMENT ====================
const { Dropbox } = require('dropbox');

// Dropbox OAuth 2.0 Configuration
const DROPBOX_APP_KEY = 'ho5ep3i58l3tvgu';
const DROPBOX_APP_SECRET = '9fy0w0pgaafyk3e';
const DROPBOX_REFRESH_TOKEN = 'Vjhcbg66GMgAAAAAAAAAARJPgSupFcZdyXFkXiFx7VP-oXv_64RQKmtTLUYfPtm3';

// ==================== CRITICAL FIX: RENDER DOMAIN DETECTION ====================
const IS_RENDER = process.env.RENDER === 'true' || process.env.RENDER_EXTERNAL_URL !== undefined;
const PORT = process.env.PORT || 10000;
const MAX_MEMORY_MB = 450;
const MAX_SESSIONS = IS_RENDER ? 30 : 100;

// Auto-detect Render domain
const RENDER_DOMAIN = process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`;

/**
 * Extract just the domain name without .render.com
 */
function getShortDomainName() {
    if (!RENDER_DOMAIN) return 'local';
    
    // Remove http:// or https://
    let domain = RENDER_DOMAIN.replace(/^https?:\/\//, '');
    
    // Remove .render.com and any other subdomains, keep only the main name
    domain = domain.replace(/\.render\.com$/, '');
    domain = domain.replace(/\.onrender\.com$/, '');
    domain = domain.split('.')[0]; // Take only the first part before any dots
    
    console.log(`🌐 Short domain name: ${domain}`);
    return domain;
}

const SHORT_DOMAIN = getShortDomainName();

// Global Dropbox client instance
let dbx = null;
let isDropboxInitialized = false;

/**
 * Get Dropbox access token using refresh token - FIXED VERSION
 */
async function getDropboxAccessToken() {
    try {
        console.log('🔑 Getting Dropbox access token...');
        
        if (!DROPBOX_REFRESH_TOKEN) {
            console.log('❌ No Dropbox refresh token configured');
            return null;
        }

        const response = await axios.post(
            'https://api.dropbox.com/oauth2/token',
            new URLSearchParams({
                grant_type: 'refresh_token',
                refresh_token: DROPBOX_REFRESH_TOKEN,
                client_id: DROPBOX_APP_KEY,
                client_secret: DROPBOX_APP_SECRET
            }),
            {
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                timeout: 15000
            }
        );

        if (!response.data.access_token) {
            throw new Error('No access token in response');
        }

        console.log('✅ Dropbox access token obtained successfully');
        return response.data.access_token;
        
    } catch (error) {
        console.error('❌ Failed to get Dropbox access token:');
        if (error.response) {
            console.error('   Status:', error.response.status);
            console.error('   Data:', error.response.data);
        } else {
            console.error('   Message:', error.message);
        }
        return null;
    }
}

/**
 * Initialize Dropbox client - FIXED VERSION
 */
async function initializeDropbox() {
    try {
        if (isDropboxInitialized && dbx) {
            return dbx;
        }

        console.log('🔄 Initializing Dropbox...');
        
        const accessToken = await getDropboxAccessToken();
        if (!accessToken) {
            console.log('❌ Failed to get Dropbox access token');
            return null;
        }
        
        // Initialize Dropbox with access token
        dbx = new Dropbox({ 
            accessToken: accessToken,
            clientId: DROPBOX_APP_KEY
        });
        
        // Test the connection
        try {
            await dbx.usersGetCurrentAccount();
            console.log('✅ Dropbox initialized and verified successfully');
            isDropboxInitialized = true;
            return dbx;
        } catch (testError) {
            console.log('❌ Dropbox connection test failed:', testError.message);
            return null;
        }
        
    } catch (error) {
        console.error('❌ Dropbox initialization failed:', error.message);
        return null;
    }
}

/**
 * Make Dropbox request with error handling - FIXED
 */
async function makeDropboxRequest(apiCall) {
    try {
        if (!dbx) {
            await initializeDropbox();
            if (!dbx) {
                throw new Error('Dropbox client not available');
            }
        }
        return await apiCall();
    } catch (error) {
        console.error('Dropbox request error:', error);
        
        // If it's an auth error, try to refresh token once
        if (error.status === 401) {
            console.log('🔄 Authentication failed, refreshing token...');
            const newToken = await getDropboxAccessToken();
            if (newToken && dbx) {
                dbx.setAccessToken(newToken);
                // Retry the request once
                return await apiCall();
            }
        }
        throw error;
    }
}

// ==================== DEPLOYMENT SESSION RESTORATION ====================
/**
 * Initialize deployment - check Dropbox for sessions and restore if available - SIMPLIFIED
 */
async function initializeDeployment() {
    console.log('🚀 Initializing Deployment...');
    
    // 1. Check if sessions folder exists locally first
    const hasLocalSessions = fs.existsSync(config.sessionDir) && 
                            fs.readdirSync(config.sessionDir).some(f => f.startsWith('session_'));
    
    if (hasLocalSessions) {
        console.log('✅ Found local sessions, attempting to reconnect...');
        await autoReconnectRestoredSessions();
        return true;
    }
    
    // 2. Try to restore from Dropbox only if no local sessions
    console.log('📭 No local sessions found, checking Dropbox...');
    
    try {
        const restored = await restoreSessionsFromDropbox();
        
        if (restored) {
            console.log('✅ Successfully restored sessions from Dropbox');
            await autoReconnectRestoredSessions();
            return true;
        } else {
            console.log('ℹ️ No sessions found in Dropbox, starting fresh');
            // Initialize Dropbox for future backups even if no restore
            await initializeDropbox().catch(() => {
                console.log('⚠️ Dropbox initialization failed, backups will be disabled');
            });
            return false;
        }
    } catch (error) {
        console.log('⚠️ Dropbox restore failed, starting fresh:', error.message);
        return false;
    }
}

/**
 * Auto-reconnect restored sessions after downloading from Dropbox
 */
async function autoReconnectRestoredSessions() {
    try {
        if (!fs.existsSync(config.sessionDir)) {
            console.log('📭 No session directory found after restore');
            return;
        }

        const sessionFolders = fs.readdirSync(config.sessionDir)
            .filter(folder => folder.startsWith('session_'))
            .map(folder => {
                // Extract phone number from session folder name
                const phoneNumber = folder.replace('session_', '');
                return {
                    folder: folder,
                    phoneNumber: phoneNumber,
                    path: path.join(config.sessionDir, folder)
                };
            });

        console.log(`🔍 Found ${sessionFolders.length} restored sessions to reconnect`);

        let reconnectCount = 0;
        
        for (const session of sessionFolders) {
            try {
                console.log(`🔄 Auto-reconnecting session: ${session.phoneNumber}`);
                
                // Check if session files exist and are valid
                const sessionFiles = fs.readdirSync(session.path);
                const hasCreds = sessionFiles.includes('creds.json');
                
                if (hasCreds) {
                    // Use the existing PhistarBotIncStart function to reconnect
                    await PhistarBotIncStart(session.phoneNumber, "BIGDADDY");
                    reconnectCount++;
                    console.log(`✅ Auto-reconnected: ${session.phoneNumber}`);
                } else {
                    console.log(`❌ Session ${session.phoneNumber} missing creds.json, skipping`);
                }
                
                // Add small delay to avoid rate limiting
                await new Promise(resolve => setTimeout(resolve, 3000));
                
            } catch (error) {
                console.error(`❌ Failed to auto-reconnect ${session.phoneNumber}:`, error.message);
            }
        }

        console.log(`✅ Auto-reconnect completed: ${reconnectCount}/${sessionFolders.length} sessions reconnected`);
        
    } catch (error) {
        console.error('❌ Auto-reconnect error:', error);
    }
}

// Import token from external file with error handling
let prefixFromToken;
try {
    const tokenConfig = require('./token.js');
    prefixFromToken = tokenConfig.prefix;
    if (typeof prefixFromToken !== 'string') {
        console.warn('Invalid prefix configuration in token.js: prefix must be a string. Treating as empty prefix.');
        prefixFromToken = '';
    }
} catch (error) {
    console.error('Error loading token.js file:', error.message);
    console.log('Please create a token.js file with the following content:');
    console.log('module.exports = {');
    console.log('    prefix: \'\'');
    console.log('};');
    process.exit(1);
}

// ==================== Configuration ====================
const config = {
    prefix: prefixFromToken,
    ownerId: '6300694007',
    sessionDir: path.join(__dirname, 'phistar_sessions'),
    mediaDir: path.join(__dirname, 'phistar-media'),
    logDir: path.join(__dirname, 'logs'),
    maxFileSize: 50 * 1024 * 1024,
    reconnectDelay: 5000,
    maxReconnectAttempts: 5,
    browser: Browsers.windows('Firefox'),
    messageSendTimeout: 8000,
    maxMediaCacheAge: 30 * 60 * 1000,
    maxMessageCacheSize: 1000,
    maxProcessedMessages: 5000,
    // Dropbox backup settings
    dropboxBackupInterval: 60 * 60 * 1000, // 1 hour
    dropboxMaxRetries: 3,
    dropboxRetryDelay: 5000
};

// ==================== SIMPLIFIED DROPBOX BACKUP SYSTEM ====================

/**
 * Upload entire sessions folder as ZIP to Dropbox - SIMPLIFIED
 */
async function backupSessionsToDropbox() {
    try {
        if (!dbx) {
            await initializeDropbox();
            if (!dbx) {
                console.log('❌ Dropbox client not initialized');
                return { success: false, error: 'Dropbox not configured' };
            }
        }

        if (!fs.existsSync(config.sessionDir)) {
            console.log('📭 No session directory to backup');
            return { success: false, error: 'No sessions to backup' };
        }

        const sessionFolders = fs.readdirSync(config.sessionDir)
            .filter(folder => folder.startsWith('session_'));
        
        if (sessionFolders.length === 0) {
            console.log('📭 No sessions to backup');
            return { success: false, error: 'No active sessions found' };
        }

        console.log(`📤 Backing up ${sessionFolders.length} sessions to Dropbox...`);

        // Use only the short domain name as the backup folder
        const backupFolderName = SHORT_DOMAIN;
        console.log(`📁 Using backup folder: ${backupFolderName}`);

        // Create a temporary zip file of the entire sessions directory
        const zipFilePath = path.join(__dirname, `${backupFolderName}_sessions.zip`);
        
        try {
            // Create zip using child process
            await new Promise((resolve, reject) => {
                const { spawn } = require('child_process');
                const zipProcess = spawn('zip', ['-r', zipFilePath, 'phistar_sessions'], {
                    cwd: __dirname
                });
                
                zipProcess.on('close', (code) => {
                    if (code === 0) {
                        resolve();
                    } else {
                        reject(new Error(`Zip process failed with code ${code}`));
                    }
                });
                
                zipProcess.on('error', reject);
            });
            
            console.log('✅ Created sessions zip file');
        } catch (zipError) {
            console.log('⚠️ Zip creation failed, uploading files individually...');
            return await uploadSessionsIndividually(backupFolderName, sessionFolders);
        }

        // Upload the zip file to Dropbox
        try {
            const zipBuffer = fs.readFileSync(zipFilePath);
            
            await makeDropboxRequest(() =>
                dbx.filesUpload({
                    path: `/${backupFolderName}/phistar_sessions.zip`,
                    contents: zipBuffer,
                    mode: { '.tag': 'overwrite' },
                    autorename: false
                })
            );
            
            console.log('✅ Uploaded sessions zip to Dropbox');
            
            // Clean up temporary zip file
            fs.unlinkSync(zipFilePath);
            
            return { 
                success: true, 
                message: `Successfully backed up ${sessionFolders.length} sessions`,
                sessionsBackedUp: sessionFolders.length,
                method: 'zip'
            };
            
        } catch (uploadError) {
            console.log('⚠️ Zip upload failed, trying individual files...');
            // Clean up temporary zip file
            if (fs.existsSync(zipFilePath)) {
                fs.unlinkSync(zipFilePath);
            }
            return await uploadSessionsIndividually(backupFolderName, sessionFolders);
        }

    } catch (error) {
        console.error('❌ Error backing up sessions to Dropbox:', error.message);
        return { 
            success: false, 
            error: `Backup failed: ${error.message}` 
        };
    }
}

/**
 * Fallback: Upload sessions individually
 */
async function uploadSessionsIndividually(backupFolderName, sessionFolders) {
    try {
        let successCount = 0;

        // Upload each session folder
        for (const sessionFolder of sessionFolders) {
            try {
                const sessionPath = path.join(config.sessionDir, sessionFolder);
                await uploadSessionFolder(backupFolderName, sessionFolder, sessionPath);
                successCount++;
                console.log(`✅ Backed up session: ${sessionFolder}`);
            } catch (error) {
                console.error(`❌ Failed to backup ${sessionFolder}:`, error.message);
            }
        }

        // Backup configuration files
        try {
            await backupConfigFiles(backupFolderName);
            await backupWelcomeDatabase(backupFolderName);
            console.log('✅ Backed up configuration files and welcome database');
        } catch (error) {
            console.error('❌ Failed to backup config files:', error.message);
        }

        console.log(`✅ Sessions backup completed: ${successCount}/${sessionFolders.length} sessions backed up`);
        
        if (successCount > 0) {
            return { 
                success: true, 
                message: `Successfully uploaded ${successCount} sessions`,
                sessionsBackedUp: successCount,
                totalSessions: sessionFolders.length,
                method: 'individual'
            };
        } else {
            return { 
                success: false, 
                error: 'No sessions were backed up successfully' 
            };
        }
    } catch (error) {
        console.error('Individual upload failed:', error);
        return { success: false, error: error.message };
    }
}

/**
 * Upload individual session folder to Dropbox
 */
async function uploadSessionFolder(backupFolder, sessionFolder, sessionPath) {
    const files = fs.readdirSync(sessionPath);
    
    for (const file of files) {
        const filePath = path.join(sessionPath, file);
        if (fs.statSync(filePath).isFile()) {
            const fileBuffer = fs.readFileSync(filePath);
            
            await makeDropboxRequest(() =>
                dbx.filesUpload({
                    path: `/${backupFolder}/phistar_sessions/${sessionFolder}/${file}`,
                    contents: fileBuffer,
                    mode: { '.tag': 'overwrite' },
                    autorename: false
                })
            );
        }
    }
}

/**
 * Backup configuration files to unique folder
 */
async function backupConfigFiles(backupFolder) {
    const configFiles = ['modes.json', 'autostatusview.json'];
    
    for (const configFile of configFiles) {
        const configPath = path.join(config.sessionDir, configFile);
        if (fs.existsSync(configPath)) {
            const fileBuffer = fs.readFileSync(configPath);
            await makeDropboxRequest(() =>
                dbx.filesUpload({
                    path: `/${backupFolder}/phistar_sessions/${configFile}`,
                    contents: fileBuffer,
                    mode: { '.tag': 'overwrite' },
                    autorename: false
                })
            );
        }
    }
}

/**
 * Backup welcome database to Dropbox
 */
async function backupWelcomeDatabase(backupFolder) {
    try {
        if (fs.existsSync(WELCOME_DB_PATH)) {
            const fileBuffer = fs.readFileSync(WELCOME_DB_PATH);
            await makeDropboxRequest(() =>
                dbx.filesUpload({
                    path: `/${backupFolder}/phistar_sessions/welcome_messages.json`,
                    contents: fileBuffer,
                    mode: { '.tag': 'overwrite' },
                    autorename: false
                })
            );
        }
    } catch (error) {
        console.error('Error backing up welcome database:', error);
    }
}

/**
 * Enhanced function to restore sessions from Dropbox - SIMPLIFIED
 */
async function restoreSessionsFromDropbox() {
    try {
        if (!dbx) {
            await initializeDropbox();
            if (!dbx) {
                console.log('❌ Dropbox client not available');
                return false;
            }
        }

        console.log('🔍 Checking for Dropbox session backup...');
        console.log(`📁 Looking for folder: ${SHORT_DOMAIN}`);
        
        const backupFolderName = SHORT_DOMAIN;

        // Check if the backup folder exists
        try {
            await makeDropboxRequest(() =>
                dbx.filesGetMetadata({
                    path: `/${backupFolderName}`
                })
            );
            console.log('✅ Found backup folder in Dropbox');
        } catch (error) {
            if (error.status === 409) {
                console.log('📭 No session backup folder found in Dropbox');
                return false;
            } else {
                console.log('❌ Error checking Dropbox folder:', error.message);
                return false;
            }
        }

        console.log('📥 Downloading sessions from Dropbox...');
        
        // First try to download zip file
        try {
            const zipDownloaded = await downloadAndExtractZip(backupFolderName);
            if (zipDownloaded) {
                console.log('✅ Successfully restored sessions from zip file');
                return true;
            }
        } catch (zipError) {
            console.log('⚠️ Zip download failed, trying individual files...');
        }

        // Fallback to individual file download
        return await downloadSessionsIndividually(backupFolderName);

    } catch (error) {
        console.error('❌ Error restoring sessions from Dropbox:', error.message);
        return false;
    }
}

/**
 * Download and extract zip file from Dropbox
 */
async function downloadAndExtractZip(backupFolderName) {
    try {
        const downloadResponse = await makeDropboxRequest(() =>
            dbx.filesDownload({
                path: `/${backupFolderName}/phistar_sessions.zip`
            })
        );

        const zipBuffer = downloadResponse.result.fileBinary;
        const zipFilePath = path.join(__dirname, 'restored_sessions.zip');
        
        // Save zip file
        fs.writeFileSync(zipFilePath, zipBuffer);
        console.log('✅ Downloaded sessions zip file');

        // Extract zip file
        await new Promise((resolve, reject) => {
            const { spawn } = require('child_process');
            const unzipProcess = spawn('unzip', ['-o', zipFilePath, '-d', __dirname]);
            
            unzipProcess.on('close', (code) => {
                if (code === 0) {
                    resolve();
                } else {
                    reject(new Error(`Unzip process failed with code ${code}`));
                }
            });
            
            unzipProcess.on('error', reject);
        });

        console.log('✅ Extracted sessions from zip file');
        
        // Clean up zip file
        fs.unlinkSync(zipFilePath);
        
        return true;
    } catch (error) {
        console.log('Zip download/extract failed:', error.message);
        return false;
    }
}

/**
 * Fallback: Download sessions individually
 */
async function downloadSessionsIndividually(backupFolderName) {
    try {
        // List all files in the backup folder
        const listResponse = await makeDropboxRequest(() =>
            dbx.filesListFolder({
                path: `/${backupFolderName}/phistar_sessions`
            })
        );

        const entries = listResponse.result.entries;
        console.log(`📊 Found ${entries.length} items in Dropbox backup`);
        
        let restoredCount = 0;

        for (const entry of entries) {
            if (entry['.tag'] === 'folder' && entry.name.startsWith('session_')) {
                try {
                    console.log(`📥 Restoring session folder: ${entry.name}`);
                    await restoreSessionFolder(backupFolderName, entry.name);
                    restoredCount++;
                    console.log(`✅ Restored session: ${entry.name}`);
                } catch (error) {
                    console.error(`❌ Failed to restore ${entry.name}:`, error.message);
                }
            } else if (entry['.tag'] === 'file') {
                try {
                    if (['modes.json', 'autostatusview.json', 'welcome_messages.json'].includes(entry.name)) {
                        console.log(`📥 Restoring config file: ${entry.name}`);
                        await restoreConfigFile(backupFolderName, entry.name);
                        console.log(`✅ Restored config: ${entry.name}`);
                    }
                } catch (error) {
                    console.error(`❌ Failed to restore ${entry.name}:`, error.message);
                }
            }
        }

        if (restoredCount > 0) {
            console.log(`✅ Restored ${restoredCount} sessions from Dropbox`);
            return true;
        } else {
            console.log('📭 No session folders found to restore');
            return false;
        }
    } catch (error) {
        console.error('Individual download failed:', error);
        return false;
    }
}

/**
 * Enhanced session folder restoration
 */
async function restoreSessionFolder(backupFolder, sessionFolder) {
    const sessionPath = path.join(config.sessionDir, sessionFolder);
    
    // Create session directory
    if (!fs.existsSync(sessionPath)) {
        fs.mkdirSync(sessionPath, { recursive: true });
        console.log(`📁 Created session directory: ${sessionFolder}`);
    }

    // List files in the session folder on Dropbox
    const listResponse = await makeDropboxRequest(() =>
        dbx.filesListFolder({
            path: `/${backupFolder}/phistar_sessions/${sessionFolder}`
        })
    );

    console.log(`📄 Found ${listResponse.result.entries.length} files in ${sessionFolder}`);
    
    let fileCount = 0;
    
    for (const entry of listResponse.result.entries) {
        if (entry['.tag'] === 'file') {
            try {
                const downloadResponse = await makeDropboxRequest(() =>
                    dbx.filesDownload({
                        path: entry.path_lower
                    })
                );

                const filePath = path.join(sessionPath, entry.name);
                fs.writeFileSync(filePath, downloadResponse.result.fileBinary);
                fileCount++;
                console.log(`✅ Downloaded: ${entry.name}`);
            } catch (error) {
                console.error(`❌ Failed to download ${entry.name}:`, error.message);
            }
        }
    }
    
    console.log(`✅ Restored ${fileCount} files for session ${sessionFolder}`);
}

/**
 * Restore configuration file
 */
async function restoreConfigFile(backupFolder, configFile) {
    const downloadResponse = await makeDropboxRequest(() =>
        dbx.filesDownload({
            path: `/${backupFolder}/phistar_sessions/${configFile}`
        })
    );

    let filePath;
    if (configFile === 'welcome_messages.json') {
        filePath = WELCOME_DB_PATH;
        // Ensure database directory exists
        if (!fs.existsSync(path.dirname(filePath))) {
            fs.mkdirSync(path.dirname(filePath), { recursive: true });
        }
    } else {
        filePath = path.join(config.sessionDir, configFile);
    }
    
    fs.writeFileSync(filePath, downloadResponse.result.fileBinary);
}

/**
 * Manual session backup endpoint
 */
async function manualSessionBackup() {
    try {
        console.log('🔄 Manual session backup requested...');
        const result = await backupSessionsToDropbox();
        
        return result;
        
    } catch (error) {
        console.error('Manual backup error:', error);
        return { 
            success: false, 
            error: error.message 
        };
    }
}

/**
 * Check if Dropbox session backup exists
 */
async function checkDropboxSessionBackup() {
    try {
        if (!dbx) {
            await initializeDropbox();
            if (!dbx) return false;
        }

        const backupFolderName = SHORT_DOMAIN;
        
        try {
            // Check for zip file first
            await makeDropboxRequest(() =>
                dbx.filesGetMetadata({
                    path: `/${backupFolderName}/phistar_sessions.zip`
                })
            );
            return true;
        } catch (zipError) {
            // Check for folder structure
            try {
                await makeDropboxRequest(() =>
                    dbx.filesGetMetadata({
                        path: `/${backupFolderName}/phistar_sessions`
                    })
                );
                return true;
            } catch (folderError) {
                if (folderError.status === 409) {
                    return false;
                }
                throw folderError;
            }
        }
    } catch (error) {
        console.error('Check backup error:', error);
        return false;
    }
}

// ==================== ENHANCED WELCOME MESSAGE DATABASE ====================
const WELCOME_DB_PATH = path.join(__dirname, 'database', 'welcome_messages.json');

/**
 * Initialize welcome message database
 */
function initWelcomeDatabase() {
    try {
        if (!fs.existsSync(path.dirname(WELCOME_DB_PATH))) {
            fs.mkdirSync(path.dirname(WELCOME_DB_PATH), { recursive: true });
        }
        
        if (!fs.existsSync(WELCOME_DB_PATH)) {
            const initialData = {
                welcomeSent: {},
                welcomeSettings: {
                    enabled: true,
                    message: `*Hey owner 🥺*\n\nNeed help type ${config.prefix}menu\nor \n${config.prefix}mainmenu\n\n*Note:* Autostatusview is set to {autostatusview} meaning I will {autostatusviewText}be viewing statuses on your WhatsApp.\n\nTo turn it {autostatusviewToggle} use:\n*${config.prefix}autostatusview {autostatusviewToggle}*\n\n> *BIG DADDY V3 SUCCESSFULLY CONNECTED*`,
                    imageUrl: 'https://i.postimg.cc/Kj5cMYwB/IMG-20250830-WA0005.jpg'
                },
                version: '2.0'
            };
            fs.writeFileSync(WELCOME_DB_PATH, JSON.stringify(initialData, null, 2));
            console.log('✅ Welcome message database initialized');
        }
    } catch (error) {
        console.error('❌ Error initializing welcome database:', error);
    }
}

/**
 * Read welcome message database
 */
function readWelcomeDatabase() {
    try {
        if (!fs.existsSync(WELCOME_DB_PATH)) {
            initWelcomeDatabase();
        }
        const data = fs.readFileSync(WELCOME_DB_PATH, 'utf8');
        return JSON.parse(data);
    } catch (error) {
        console.error('❌ Error reading welcome database:', error);
        return { welcomeSent: {}, welcomeSettings: {} };
    }
}

/**
 * Write to welcome message database
 */
function writeWelcomeDatabase(data) {
    try {
        fs.writeFileSync(WELCOME_DB_PATH, JSON.stringify(data, null, 2));
        return true;
    } catch (error) {
        console.error('❌ Error writing welcome database:', error);
        return false;
    }
}

/**
 * Check if welcome message has been sent to a number
 */
function hasWelcomeBeenSent(phoneNumber) {
    const db = readWelcomeDatabase();
    return db.welcomeSent[phoneNumber] || false;
}

/**
 * Mark welcome message as sent for a number
 */
function markWelcomeAsSent(phoneNumber) {
    const db = readWelcomeDatabase();
    db.welcomeSent[phoneNumber] = {
        sent: true,
        timestamp: Date.now(),
        date: new Date().toISOString()
    };
    return writeWelcomeDatabase(db);
}

/**
 * Clear welcome sent status (for testing or re-sending)
 */
function clearWelcomeSent(phoneNumber) {
    const db = readWelcomeDatabase();
    if (db.welcomeSent[phoneNumber]) {
        delete db.welcomeSent[phoneNumber];
        return writeWelcomeDatabase(db);
    }
    return true;
}

/**
 * Get welcome message settings
 */
function getWelcomeSettings() {
    const db = readWelcomeDatabase();
    return db.welcomeSettings || {};
}

/**
 * Update welcome message settings
 */
function updateWelcomeSettings(newSettings) {
    const db = readWelcomeDatabase();
    db.welcomeSettings = { ...db.welcomeSettings, ...newSettings };
    return writeWelcomeDatabase(db);
}

// Initialize welcome database on startup
initWelcomeDatabase();

// ==================== ENHANCED GLOBAL VARIABLES ====================
const store = {
    messages: new Map(),
    contacts: new Map(),
    groupMetadata: new Map(),
    processedMessages: new Set(),
    
    loadMessage: async (jid, id) => {
        return store.messages.get(`${jid}:${id}`) || null;
    },
    
    bind: (ev) => {
        ev.on('messages.upsert', ({ messages }) => {
            messages.forEach(msg => {
                const key = `${msg.key.remoteJid}:${msg.key.id}`;
                store.messages.set(key, msg);
                setTimeout(() => {
                    store.messages.delete(key);
                    store.processedMessages.delete(key);
                }, config.maxMediaCacheAge);
            });
        });
    }
};

// Enhanced session management
const activePhistarBots = new Map();
const sessionHealthMonitor = new Map();
const messageQueue = new Map();
const commandCache = new NodeCache({ stdTTL: 300, checkperiod: 60 });
const reconnectAttempts = new Map();
const mediaRateLimit = new Map();
let isFirstLog = true;

// Enhanced session health tracking
function trackSessionHealth(phoneNumber) {
    sessionHealthMonitor.set(phoneNumber, {
        lastMessageReceived: Date.now(),
        lastMessageProcessed: Date.now(),
        totalMessages: 0,
        errors: 0,
        isHealthy: true,
        connectionState: 'connected'
    });
}

function updateSessionHealth(phoneNumber, type = 'message') {
    const health = sessionHealthMonitor.get(phoneNumber) || {
        lastMessageReceived: Date.now(),
        lastMessageProcessed: Date.now(),
        totalMessages: 0,
        errors: 0,
        isHealthy: true,
        connectionState: 'connected'
    };
    
    if (type === 'message') {
        health.lastMessageReceived = Date.now();
        health.totalMessages++;
    } else if (type === 'processed') {
        health.lastMessageProcessed = Date.now();
    } else if (type === 'error') {
        health.errors++;
        if (health.errors > 10) {
            health.isHealthy = false;
            health.connectionState = 'degraded';
        }
    } else if (type === 'reset') {
        health.errors = 0;
        health.isHealthy = true;
        health.connectionState = 'connected';
    } else if (type === 'disconnected') {
        health.connectionState = 'disconnected';
    }
    
    sessionHealthMonitor.set(phoneNumber, health);
}

// Enhanced message queue system
function addToMessageQueue(phoneNumber, message) {
    if (!messageQueue.has(phoneNumber)) {
        messageQueue.set(phoneNumber, []);
    }
    
    const queue = messageQueue.get(phoneNumber);
    queue.push({
        ...message,
        timestamp: Date.now(),
        id: `${phoneNumber}:${Date.now()}:${Math.random().toString(36).substr(2, 9)}`
    });
    
    // Limit queue size to prevent memory issues
    if (queue.length > 100) {
        queue.shift(); // Remove oldest message
    }
    
    messageQueue.set(phoneNumber, queue);
}

async function processMessageQueue(phoneNumber) {
    if (!messageQueue.has(phoneNumber) || messageQueue.get(phoneNumber).length === 0) {
        return;
    }
    
    const session = activePhistarBots.get(phoneNumber);
    if (!session || !session.PhistarBotInc || !session.PhistarBotInc.ws?.isOpen) {
        // Clear queue if session is dead
        messageQueue.delete(phoneNumber);
        return;
    }
    
    const queue = messageQueue.get(phoneNumber);
    const message = queue.shift();
    
    if (!message) return;
    
    try {
        // Process the message through your handler
        await BigDaddyHandler(session.PhistarBotInc, message, { messages: [message] }, store);
        updateSessionHealth(phoneNumber, 'processed');
    } catch (error) {
        console.error(`Queue processing error for ${phoneNumber}:`, error);
        updateSessionHealth(phoneNumber, 'error');
        
        // Re-add message to queue for retry (with limit)
        message.retries = (message.retries || 0) + 1;
        if (message.retries < 3) {
            queue.unshift(message);
        }
    }
    
    messageQueue.set(phoneNumber, queue);
}

// ==================== STORAGE MANAGEMENT ====================
function checkStorage() {
    try {
        const sessionSize = getDirectorySize(config.sessionDir);
        const mediaSize = getDirectorySize(config.mediaDir);
        const logSize = getDirectorySize(config.logDir);
        
        const totalSizeMB = (sessionSize + mediaSize + logSize) / 1024 / 1024;
        
        if (totalSizeMB > 400) {
            console.log(`Storage usage high: ${totalSizeMB.toFixed(2)}MB, cleaning up...`);
            cleanupOldFiles(config.mediaDir, 100 * 1024 * 1024);
            cleanupOldFiles(config.logDir, 50 * 1024 * 1024);
        }
    } catch (error) {
        console.error('Storage check error:', error);
    }
}

function getDirectorySize(dir) {
    if (!fs.existsSync(dir)) return 0;
    
    let totalSize = 0;
    const files = fs.readdirSync(dir, { withFileTypes: true });
    
    for (const file of files) {
        const filePath = path.join(dir, file.name);
        if (file.isDirectory()) {
            totalSize += getDirectorySize(filePath);
        } else {
            totalSize += fs.statSync(filePath).size;
        }
    }
    
    return totalSize;
}

function cleanupOldFiles(dir, maxSize) {
    if (!fs.existsSync(dir)) return;
    
    let currentSize = getDirectorySize(dir);
    if (currentSize <= maxSize) return;
    
    const files = fs.readdirSync(dir)
        .map(file => {
            const filePath = path.join(dir, file);
            return {
                path: filePath,
                time: fs.statSync(filePath).mtimeMs,
                size: fs.statSync(filePath).size
            };
        })
        .sort((a, b) => a.time - b.time);
    
    for (const file of files) {
        if (currentSize <= maxSize) break;
        
        try {
            fs.unlinkSync(file.path);
            currentSize -= file.size;
            console.log(`Deleted old file: ${file.path}`);
        } catch (error) {
            console.error(`Error deleting file ${file.path}:`, error);
        }
    }
}

// ==================== EXPRESS SERVER SETUP ====================
const express = require('express');
const app = express();

console.log('🚀 Initializing Express server with Dropbox session management...');

// ==================== MIDDLEWARE SETUP ====================
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Enhanced CORS middleware
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    
    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }
    
    console.log(`📡 ${req.method} ${req.path} from ${req.ip} at ${new Date().toISOString()}`);
    next();
});

// ==================== UPDATED ROUTE DEFINITIONS ====================

// Health check endpoint
app.get('/', (req, res) => {
    console.log('✅ Root endpoint hit');
    res.status(200).json({ 
        status: '✅ PhistarBotInc Running', 
        domain: RENDER_DOMAIN,
        activeSessions: activePhistarBots.size,
        dropboxBackup: SHORT_DOMAIN,
        dropboxEnabled: !!DROPBOX_REFRESH_TOKEN && DROPBOX_REFRESH_TOKEN !== 'YOUR_REFRESH_TOKEN_HERE',
        timestamp: new Date().toISOString()
    });
});

// New endpoint: Manual session backup
app.get('/savesession', async (req, res) => {
    console.log('💾 Manual session backup endpoint hit');
    
    try {
        const result = await manualSessionBackup();
        res.status(result.success ? 200 : 500).json(result);
    } catch (error) {
        console.error('Save session error:', error);
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

// New endpoint: Check session backup status
app.get('/backupstatus', async (req, res) => {
    console.log('📊 Backup status endpoint hit');
    
    try {
        const backupExists = await checkDropboxSessionBackup();
        res.json({
            success: true,
            backupExists: backupExists,
            backupTitle: SHORT_DOMAIN,
            dropboxConfigured: !!DROPBOX_REFRESH_TOKEN && DROPBOX_REFRESH_TOKEN !== 'YOUR_REFRESH_TOKEN_HERE',
            dropboxAuthenticated: backupExists !== false,
            lastBackup: new Date().toISOString()
        });
    } catch (error) {
        console.error('Backup status error:', error);
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

// Ping endpoint
app.get('/ping', (req, res) => {
    console.log('🏓 Ping endpoint hit');
    res.status(200).json({ 
        status: 'pong', 
        message: 'Server is alive',
        time: new Date().toISOString()
    });
});

// Pair endpoint - FIXED (returns only pairing code)
app.get('/pair', async (req, res) => {
    console.log('🔗 Pair endpoint hit with query:', req.query);
    
    try {
        const { phoneNumber, pairCode = "BIGDADDY" } = req.query;
        
        // Input validation
        if (!phoneNumber) {
            return res.status(400).json({ 
                success: false, 
                error: 'Phone number is required: /pair?phoneNumber=2349128019###' 
            });
        }

        if (!/^\d+$/.test(phoneNumber)) {
            return res.status(400).json({ 
                success: false, 
                error: 'Invalid phone number format' 
            });
        }

        // Check if number is already connected with PROPER validation
        if (activePhistarBots.has(phoneNumber)) {
            const existingConn = activePhistarBots.get(phoneNumber).PhistarBotInc;
            // Only consider it connected if it has a user and open connection
            if (existingConn && existingConn.user && existingConn.ws && existingConn.ws.isOpen) {
                return res.status(400).json({ 
                    success: false, 
                    error: `Number ${phoneNumber} is already connected. Use /delpair first.`
                });
            } else {
                // Clean up stale connection - this is important!
                console.log(`🧹 Cleaning up stale connection for ${phoneNumber}`);
                activePhistarBots.delete(phoneNumber);
                sessionHealthMonitor.delete(phoneNumber);
                messageQueue.delete(phoneNumber);
            }
        }

        if (activePhistarBots.size >= MAX_SESSIONS) {
            return res.status(400).json({ 
                success: false, 
                error: `Maximum session limit reached (${MAX_SESSIONS}). Cannot connect ${phoneNumber}.`
            });
        }

        console.log(`🔄 Starting pair process for: ${phoneNumber}`);
        
        // Capture console output to get the pairing code
        const originalConsoleLog = console.log;
        let pairingCode = null;
        let pairingCodeDetected = false;

        console.log = (...args) => {
            const message = args.join(' ');
            
            // Look for pairing code messages
            if (message.includes('Pairing code for') || message.includes('pairing code') || message.includes('BIGD-ADDY')) {
                pairingCodeDetected = true;
                // Extract the code from the message
                const codeMatch = message.match(/(BIGD-ADDY|\d{4}-\d{4}|[A-Z]+-[A-Z]+)/);
                if (codeMatch) {
                    pairingCode = codeMatch[1];
                }
            }
            
            // Also check if the next line contains the code
            if (pairingCodeDetected && !pairingCode && message.trim().length > 0) {
                const codeMatch = message.trim().match(/(BIGD-ADDY|\d{4}-\d{4}|[A-Z]+-[A-Z]+)/);
                if (codeMatch) {
                    pairingCode = codeMatch[1];
                    pairingCodeDetected = false;
                }
            }
            
            // Still output to console
            originalConsoleLog.apply(console, args);
        };

        try {
            // Run the pairing process
            await PhistarBotIncStart(phoneNumber, pairCode);
            
            // Wait longer for the pairing code to be printed (up to 10 seconds)
            for (let i = 0; i < 10; i++) {
                if (pairingCode) break; // Exit early if we got the code
                await new Promise(resolve => setTimeout(resolve, 1000));
            }
            
        } catch (error) {
            console.log = originalConsoleLog; // Restore console on error
            throw error;
        }
        
        // Restore original console.log
        console.log = originalConsoleLog;

        if (pairingCode) {
            // Return ONLY the pairing code
            res.json({ 
                success: true, 
                pairingCode: pairingCode
            });
        } else {
            // If no pairing code was found, check if it's actually connected now
            if (activePhistarBots.has(phoneNumber)) {
                const conn = activePhistarBots.get(phoneNumber).PhistarBotInc;
                if (conn && conn.user) {
                    res.json({ 
                        success: true, 
                        message: `${phoneNumber} is already registered and connected`
                    });
                } else {
                    res.json({ 
                        success: false, 
                        error: `Pairing process started but no code received. Check server logs.`
                    });
                }
            } else {
                res.json({ 
                    success: false, 
                    error: `Pairing process failed. Number not added to active sessions.`
                });
            }
        }
        
    } catch (error) {
        console.error('Pair error:', error);
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

// Delpair endpoint - FIXED
app.get('/delpair', async (req, res) => {
    console.log('🗑️ Delpair endpoint hit with query:', req.query);
    
    try {
        const { phoneNumber } = req.query;
        
        if (!phoneNumber) {
            return res.status(400).json({ 
                success: false, 
                error: 'Phone number is required' 
            });
        }

        console.log(`🔍 Processing delpair for: ${phoneNumber}`);
        
        // Enhanced cleanup - also clear welcome message tracking
        if (activePhistarBots.has(phoneNumber)) {
            const session = activePhistarBots.get(phoneNumber);
            if (session.PhistarBotInc?.ws) {
                session.PhistarBotInc.ws.close();
            }
            activePhistarBots.delete(phoneNumber);
            sessionHealthMonitor.delete(phoneNumber);
            messageQueue.delete(phoneNumber);
        }

        // Clear welcome message tracking when session is deleted
        clearWelcomeSent(phoneNumber);

        const sessionPath = path.join(config.sessionDir, `session_${phoneNumber}`);
        if (fs.existsSync(sessionPath)) {
            fs.rmSync(sessionPath, { recursive: true, force: true });
            const modes = readModes();
            if (modes[phoneNumber]) {
                delete modes[phoneNumber];
                fs.writeFileSync(modeFilePath, JSON.stringify(modes, null, 2), { mode: 0o600 });
            }
            const autostatusviewStates = readAutostatusview();
            if (autostatusviewStates[phoneNumber]) {
                delete autostatusviewStates[phoneNumber];
                fs.writeFileSync(autostatusviewFilePath, JSON.stringify(autostatusviewStates, null, 2), { mode: 0o600 });
            }
        }

        res.json({ 
            success: true, 
            message: `✅ Session deleted for ${phoneNumber}` 
        });
        
    } catch (error) {
        console.error('Delpair error:', error);
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

// Sessions list endpoint with enhanced health info
app.get('/sessions', (req, res) => {
    console.log('📱 Sessions endpoint hit');
    const sessions = Array.from(activePhistarBots.entries()).map(([number, session]) => {
        const health = sessionHealthMonitor.get(number) || {};
        const queueSize = messageQueue.get(number)?.length || 0;
        const welcomeSent = hasWelcomeBeenSent(number);
        
        return {
            phoneNumber: number,
            mode: session.PhistarBotInc.public ? 'public' : 'self',
            autostatusview: session.PhistarBotInc.autostatusview ? 'on' : 'off',
            health: health.connectionState || 'unknown',
            messagesProcessed: health.totalMessages || 0,
            errors: health.errors || 0,
            queueSize: queueSize,
            welcomeSent: welcomeSent,
            lastActivity: health.lastMessageProcessed ? new Date(health.lastMessageProcessed).toISOString() : 'unknown',
            isConnected: session.PhistarBotInc?.ws?.isOpen || false
        };
    });
    
    res.json({ 
        success: true,
        total: sessions.length,
        sessions: sessions,
        timestamp: new Date().toISOString()
    });
});

// Status endpoint for debugging
app.get('/status', (req, res) => {
    console.log('📊 Status endpoint hit');
    const memoryUsage = process.memoryUsage();
    
    res.json({
        success: true,
        server: 'running',
        activeConnections: activePhistarBots.size,
        memoryUsage: {
            heapUsed: `${(memoryUsage.heapUsed / 1024 / 1024).toFixed(2)}MB`,
            heapTotal: `${(memoryUsage.heapTotal / 1024 / 1024).toFixed(2)}MB`,
            rss: `${(memoryUsage.rss / 1024 / 1024).toFixed(2)}MB`
        },
        messageQueues: Array.from(messageQueue.entries()).reduce((acc, [k, v]) => {
            acc[k] = v.length;
            return acc;
        }, {}),
        uptime: Math.floor(process.uptime()),
        timestamp: new Date().toISOString()
    });
});

// Broadcast endpoint
app.post('/broadcast', async (req, res) => {
    console.log('📢 Broadcast endpoint hit');
    
    try {
        const { message, authorization } = req.body;
        
        // Simple authorization check
        if (!authorization || authorization !== 'PhistarBotInc2025') {
            return res.status(401).json({
                success: false,
                error: 'Unauthorized: Invalid authorization token'
            });
        }

        if (!message) {
            return res.status(400).json({
                success: false,
                error: 'Message is required'
            });
        }

        const broadcastCount = activePhistarBots.size;
        if (broadcastCount === 0) {
            return res.status(400).json({
                success: false,
                error: 'No active WhatsApp sessions to broadcast to'
            });
        }

        // Default broadcast image
        const broadcastImage = 'https://i.postimg.cc/Kj5cMYwB/IMG-20250830-WA0005.jpg';
        
        let successCount = 0;
        let failCount = 0;
        const results = [];

        // Send broadcast to each connected WhatsApp account
        for (const [number, session] of activePhistarBots) {
            try {
                const PhistarBotInc = session.PhistarBotInc;
                
                // Check if connection is still open and healthy
                if (!PhistarBotInc?.ws?.isOpen) {
                    results.push(`❌ ${number}: Connection closed`);
                    failCount++;
                    continue;
                }

                // Check session health
                const health = sessionHealthMonitor.get(number);
                if (health && !health.isHealthy) {
                    results.push(`⚠️ ${number}: Session unhealthy`);
                    failCount++;
                    continue;
                }

                // Send image with caption
                await PhistarBotInc.sendMessage(`${number}@s.whatsapp.net`, {
                    image: { url: broadcastImage },
                    caption: `*📢 Broadcast Message*\n\n${message}\n\n_This is a broadcast message sent to all connected accounts._`,
                });

                results.push(`✅ ${number}: Sent successfully`);
                successCount++;
                
                // Add small delay to avoid rate limiting
                await new Promise(resolve => setTimeout(resolve, 1000));
                
            } catch (error) {
                console.error(`Broadcast failed for ${number}:`, error);
                results.push(`❌ ${number}: ${error.message}`);
                failCount++;
            }
        }

        res.json({
            success: true,
            message: 'Broadcast completed',
            results: {
                total: broadcastCount,
                success: successCount,
                failed: failCount,
                details: results.slice(0, 20) // Limit details to prevent huge response
            }
        });

    } catch (error) {
        console.error('Broadcast endpoint error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// List modes endpoint
app.get('/modes', (req, res) => {
    console.log('📊 Modes endpoint hit');
    
    try {
        const modes = readModes();
        const autostatusviewStates = readAutostatusview();
        const modeData = {};
        
        for (const number of Object.keys(modes)) {
            modeData[number] = {
                mode: modes[number],
                autostatusview: autostatusviewStates[number] || 'on',
                isActive: activePhistarBots.has(number),
                welcomeSent: hasWelcomeBeenSent(number),
                health: sessionHealthMonitor.get(number)?.connectionState || 'unknown'
            };
        }
        
        res.json({
            success: true,
            modes: modeData,
            timestamp: new Date().toISOString()
        });
    } catch (error) {
        console.error('Modes endpoint error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Welcome message management endpoints
app.get('/welcome-status', (req, res) => {
    console.log('📋 Welcome status endpoint hit');
    
    try {
        const db = readWelcomeDatabase();
        const welcomeStats = {
            totalNumbers: Object.keys(db.welcomeSent).length,
            welcomeEnabled: db.welcomeSettings.enabled,
            welcomeMessage: db.welcomeSettings.message,
            welcomeImage: db.welcomeSettings.imageUrl
        };
        
        res.json({
            success: true,
            ...welcomeStats,
            welcomeSent: db.welcomeSent
        });
    } catch (error) {
        console.error('Welcome status error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

app.post('/reset-welcome', (req, res) => {
    console.log('🔄 Reset welcome endpoint hit');
    
    try {
        const { phoneNumber, authorization } = req.body;
        
        if (!authorization || authorization !== 'PhistarBotInc2025') {
            return res.status(401).json({
                success: false,
                error: 'Unauthorized: Invalid authorization token'
            });
        }

        if (phoneNumber) {
            // Reset specific number
            clearWelcomeSent(phoneNumber);
            res.json({
                success: true,
                message: `Welcome status reset for ${phoneNumber}`
            });
        } else {
            // Reset all
            const db = readWelcomeDatabase();
            db.welcomeSent = {};
            writeWelcomeDatabase(db);
            res.json({
                success: true,
                message: 'All welcome statuses reset'
            });
        }
    } catch (error) {
        console.error('Reset welcome error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// ==================== 404 HANDLER ====================
app.use('*', (req, res) => {
    console.log(`❌ 404: ${req.method} ${req.originalUrl} not found`);
    res.status(404).json({
        success: false,
        error: 'Endpoint not found',
        requested: req.originalUrl,
        availableEndpoints: [
            'GET /',
            'GET /ping', 
            'GET /savesession',
            'GET /backupstatus',
            'GET /pair?phoneNumber=123',
            'GET /delpair?phoneNumber=123',
            'GET /sessions',
            'GET /status',
            'GET /modes',
            'GET /welcome-status',
            'POST /reset-welcome (with authorization)',
            'POST /broadcast (with authorization)'
        ]
    });
});

// ==================== ERROR HANDLER ====================
app.use((error, req, res, next) => {
    console.error('💥 Server error:', error);
    res.status(500).json({
        success: false,
        error: 'Internal server error',
        message: error.message
    });
});

// ==================== SERVER STARTUP WITH AUTOMATIC SESSION RESTORE ====================
let server;

async function initializeServer() {
    try {
        // First, restore sessions from Dropbox if available - THIS IS CRITICAL
        await initializeDeployment();

        // Start the server
        server = app.listen(PORT, '0.0.0.0', () => {
            console.log(`✅ Express server running on port ${PORT}`);
            console.log(`🌐 Access your server at: ${RENDER_DOMAIN}`);
            console.log('📋 Available endpoints:');
            console.log(`   • GET  ${RENDER_DOMAIN}/ - Health check`);
            console.log(`   • GET  ${RENDER_DOMAIN}/savesession - Manual backup`);
            console.log(`   • GET  ${RENDER_DOMAIN}/backupstatus - Backup status`);
            console.log(`   • GET  ${RENDER_DOMAIN}/ping - Ping endpoint`);
            console.log(`   • GET  ${RENDER_DOMAIN}/pair?phoneNumber=234... - Pair WhatsApp`);
            console.log(`   • GET  ${RENDER_DOMAIN}/delpair?phoneNumber=234... - Delete session`);
            console.log(`   • GET  ${RENDER_DOMAIN}/sessions - List active sessions`);
            console.log(`   • GET  ${RENDER_DOMAIN}/status - Server status`);
            console.log(`   • GET  ${RENDER_DOMAIN}/modes - List mode settings`);
            console.log(`   • GET  ${RENDER_DOMAIN}/welcome-status - Welcome message status`);
            console.log(`   • POST ${RENDER_DOMAIN}/reset-welcome - Reset welcome status`);
            console.log(`   • POST ${RENDER_DOMAIN}/broadcast - Broadcast message`);
        });

    } catch (error) {
        console.error('❌ Server initialization failed:', error);
        process.exit(1);
    }
}

// ==================== AUTOMATIC BACKUP SCHEDULER ====================

/**
 * Schedule automatic backups
 */
function startAutomaticBackups() {
    if (!IS_RENDER || !dbx) {
        console.log('🚫 Automatic backups disabled (not on Render or no Dropbox)');
        return;
    }

    console.log(`🔄 Starting automatic backups every ${config.dropboxBackupInterval / 60000} minutes`);
    
    // Initial backup after 5 minutes
    setTimeout(() => {
        console.log('🔄 Running initial automatic backup...');
        backupSessionsToDropbox().catch(console.error);
    }, 5 * 60 * 1000);

    // Regular backups
    setInterval(() => {
        console.log('🔄 Running scheduled automatic backup...');
        backupSessionsToDropbox().catch(console.error);
    }, config.dropboxBackupInterval);

    // Backup on process exit
    process.on('SIGINT', async () => {
        console.log('🚨 Process exiting, performing final backup...');
        await backupSessionsToDropbox().catch(console.error);
        process.exit(0);
    });

    process.on('SIGTERM', async () => {
        console.log('🚨 Process terminating, performing final backup...');
        await backupSessionsToDropbox().catch(console.error);
        process.exit(0);
    });
}

// ==================== KEEP ALIVE FUNCTIONS ====================
const KEEP_ALIVE_INTERVAL = 5 * 60 * 1000;
let isKeepAliveRunning = false;

async function simpleKeepAlive() {
    if (!IS_RENDER) {
        console.log('🚫 Not on Render - keep-alive disabled');
        return;
    }

    try {
        const pingUrl = `${RENDER_DOMAIN}/ping`;
        console.log(`🔄 Pinging ${pingUrl} at ${new Date().toISOString()}`);
        
        const response = await axios.get(pingUrl, {
            timeout: 10000,
            headers: { 'Cache-Control': 'no-cache' }
        });

        console.log(`✅ Keep-alive ping successful: ${response.data.status} at ${new Date().toISOString()}`);
    } catch (error) {
        console.warn(`⚠️ Keep-alive ping failed: ${error.message}. Retrying...`);
        try {
            const retryResponse = await axios.get(pingUrl, { timeout: 10000 });
            console.log(`✅ Retry ping successful: ${retryResponse.data.status}`);
        } catch (retryError) {
            console.error(`❌ Retry failed: ${retryError.message}`);
        }
    }
}

function startSimpleKeepAlive() {
    if (!IS_RENDER || isKeepAliveRunning) return;

    isKeepAliveRunning = true;
    console.log(`🔄 Starting keep-alive pings every ${KEEP_ALIVE_INTERVAL / 60000} minutes`);

    setTimeout(simpleKeepAlive, 10000);

    const intervalId = setInterval(() => {
        simpleKeepAlive().catch(err => console.error('Keep-alive interval error:', err));
    }, KEEP_ALIVE_INTERVAL);

    process.on('SIGTERM', () => clearInterval(intervalId));
    process.on('SIGINT', () => clearInterval(intervalId));
}

// ==================== ENHANCED MEMORY MANAGEMENT ====================
function startRenderMemoryMonitor() {
    setInterval(() => {
        const memoryUsage = process.memoryUsage();
        const heapUsedMB = memoryUsage.heapUsed / 1024 / 1024;
        const heapTotalMB = memoryUsage.heapTotal / 1024 / 1024;
        
        console.log(`🧠 Memory usage: ${heapUsedMB.toFixed(2)}MB / ${heapTotalMB.toFixed(2)}MB`);
        
        if (heapUsedMB > MAX_MEMORY_MB * 0.8) {
            console.log('⚠️ High memory usage detected, running cleanup...');
            performSessionAwareCleanup();
        }
        
        if (IS_RENDER && heapUsedMB > MAX_MEMORY_MB * 0.7) {
            console.log('🔧 Render-optimized cleanup triggered');
            performRenderOptimizedCleanup();
        }
    }, 60000);
}

function performRenderOptimizedCleanup() {
    try {
        const now = Date.now();
        
        if (store.processedMessages.size > 500) {
            const messagesArray = Array.from(store.processedMessages);
            const recentMessages = messagesArray.slice(-400);
            store.processedMessages.clear();
            recentMessages.forEach(msg => store.processedMessages.add(msg));
        }
        
        mediaRateLimit.forEach((timestamp, key) => {
            if (now - timestamp > 10 * 60 * 1000) {
                mediaRateLimit.delete(key);
            }
        });
        
        messageQueue.forEach((queue, phoneNumber) => {
            const recentQueue = queue.filter(msg => now - msg.timestamp < 5 * 60 * 1000);
            messageQueue.set(phoneNumber, recentQueue);
        });
        
        commandCache.flushAll();
        
        const cacheIds = Object.keys(require.cache);
        let cleared = 0;
        for (const id of cacheIds) {
            if (!id.includes('node_modules') && 
                !id.includes('BIGDADDY.js') && 
                !id.includes('Backend.js') &&
                !id.includes('/routes/') &&
                !id.includes('/models/')) {
                delete require.cache[id];
                cleared++;
            }
        }
        
        if (global.gc) {
            global.gc();
            console.log('🗑️ Manual garbage collection performed');
        }
        
        console.log(`🔧 Render cleanup completed: cleared ${cleared} modules`);
        
    } catch (error) {
        console.error('Render cleanup error:', error);
    }
}

function performSessionAwareCleanup() {
    try {
        const now = Date.now();
        const messageAgeThreshold = 30 * 60 * 1000;
        
        if (store.processedMessages.size > 500) {
            const messagesArray = Array.from(store.processedMessages);
            const recentMessages = messagesArray.slice(-400);
            store.processedMessages.clear();
            recentMessages.forEach(msg => store.processedMessages.add(msg));
        }
        
        mediaRateLimit.forEach((timestamp, key) => {
            if (now - timestamp > 10 * 60 * 1000) {
                mediaRateLimit.delete(key);
            }
        });
        
        messageQueue.forEach((queue, phoneNumber) => {
            const recentQueue = queue.filter(msg => now - msg.timestamp < 10 * 60 * 1000);
            messageQueue.set(phoneNumber, recentQueue);
        });
        
        console.log(`🧹 Session-aware cleanup completed`);
        
    } catch (error) {
        console.error('Session cleanup error:', error);
    }
}

function cleanupLogFiles() {
    try {
        if (!fs.existsSync(config.logDir)) {
            return;
        }
        
        const files = fs.readdirSync(config.logDir);
        let deletedCount = 0;
        
        for (const file of files) {
            if (file.endsWith('.log')) {
                const filePath = path.join(config.logDir, file);
                try {
                    fs.unlinkSync(filePath);
                    deletedCount++;
                    console.log(`🗑️ Deleted log file: ${file}`);
                } catch (error) {
                    console.error(`Error deleting log file ${file}:`, error);
                }
            }
        }
        
        if (deletedCount > 0) {
            console.log(`✅ Cleaned up ${deletedCount} log files`);
        }
    } catch (error) {
        console.error('Log cleanup error:', error);
    }
}

// ==================== CHATBOT CONFIG ====================
const CHATBOT_CONFIG_PATH = './database/chatbot_config.json'

const readChatbotConfig = () => {
  try {
    if (fs.existsSync(CHATBOT_CONFIG_PATH)) {
      const data = fs.readFileSync(CHATBOT_CONFIG_PATH, 'utf8')
      return JSON.parse(data)
    }
    return {}
  } catch (error) {
    console.error('Error reading chatbot config:', error)
    return {}
  }
}

const writeChatbotConfig = (data) => {
  try {
    fs.writeFileSync(CHATBOT_CONFIG_PATH, JSON.stringify(data, null, 2))
    return true
  } catch (error) {
    console.error('Error writing chatbot config:', error)
    return false
  }
}

const initChatbotConfig = (phoneNumber) => {
  const config = readChatbotConfig()
  if (!config[phoneNumber]) {
    config[phoneNumber] = {
      dm: false,
      group: false,
      enabled: false
    }
    writeChatbotConfig(config)
  }
  return config[phoneNumber]
}

const getChatbotConfig = (phoneNumber) => {
  const config = readChatbotConfig()
  return config[phoneNumber] || initChatbotConfig(phoneNumber)
}

const updateChatbotConfig = (phoneNumber, newConfig) => {
  const config = readChatbotConfig()
  config[phoneNumber] = { ...config[phoneNumber], ...newConfig }
  return writeChatbotConfig(config)
}

async function getChatGPTResponse(prompt) {
  try {
    const response = await axios.get(
      `https://api.giftedtech.co.ke/api/ai/gpt4?apikey=gifted&q=${encodeURIComponent(prompt)}`,
      { timeout: 15000 }
    )

    if (response.data && response.data.success) {
      return response.data.result
    } else {
      throw new Error('API returned unsuccessful response')
    }
  } catch (error) {
    console.error("ChatGPT API Error:", error)
    throw new Error('Failed to get response from AI service')
  }
}

async function handleChatbotMessage(PhistarBotInc, m, phoneNumber) {
  try {
    const chatbotConfig = getChatbotConfig(phoneNumber)
    if (!chatbotConfig.enabled) return

    const isGroup = m.key.remoteJid.endsWith('@g.us')
    
    if (isGroup && !chatbotConfig.group) return
    if (!isGroup && !chatbotConfig.dm) return

    if (m.key.fromMe) return

    const prefix = config.prefix
    if (prefix && m.body && m.body.startsWith(prefix)) return

    if (!m.body || typeof m.body !== 'string') return

    const now = Date.now()
    const lastResponse = mediaRateLimit.get(`${phoneNumber}:chatbot`) || 0
    if (now - lastResponse < 2000) {
      console.log(`Rate limiting chatbot response for ${phoneNumber}`)
      return
    }
    mediaRateLimit.set(`${phoneNumber}:chatbot`, now)

    await PhistarBotInc.sendPresenceUpdate('composing', m.key.remoteJid)

    const response = await getChatGPTResponse(m.body)

    await PhistarBotInc.sendMessage(m.key.remoteJid, { text: response }, { quoted: m })

    await PhistarBotInc.sendPresenceUpdate('paused', m.key.remoteJid)

  } catch (error) {
    console.error(`Chatbot error for ${phoneNumber}:`, error)
  }
}

// ==================== DATABASE SETUP ====================
let low;
try {
    low = require('lowdb');
} catch (e) {
    console.warn('lowdb not found, using fallback');
    low = { Low: class Low { 
        constructor(adapter) { 
            this.data = { users: {}, chats: {}, game: {}, database: {}, settings: {}, setting: {}, others: {}, sticker: {} };
            this.read = () => Promise.resolve();
            this.write = () => Promise.resolve();
        }
    }};
}

class cloudDBAdapter {
    constructor(url) {
        this.url = url;
    }
    read() { return Promise.resolve({}) }
    write() { return Promise.resolve() }
}

let mongoDB;
try {
    mongoDB = require('./lib/mongoDB');
} catch (e) {
    mongoDB = class MongoDB {
        constructor(url) {
            this.url = url;
        }
        read() { return Promise.resolve({}) }
        write() { return Promise.resolve() }
    };
}

const opts = new Object(yargs(process.argv.slice(2)).exitProcess(false).parse());
global.opts = opts || {};

try {
    global.db = new Low(
        /https?:\/\//.test(opts['db'] || '') ?
        new cloudDBAdapter(opts['db']) : /mongodb/.test(opts['db']) ?
        new mongoDB(opts['db']) :
        new JSONFile(`./src/database.json`)
    );
    global.DATABASE = global.db;
    
    global.loadDatabase = async function loadDatabase() {
        if (global.db.READ) return new Promise((resolve) => setInterval(function () { 
            (!global.db.READ ? (clearInterval(this), resolve(global.db.data == null ? global.loadDatabase() : global.db.data)) : null) 
        }, 1 * 1000));
        if (global.db.data !== null) return;
        global.db.READ = true;
        await global.db.read();
        global.db.READ = false;
        global.db.data = {
            users: {}, chats: {}, game: {}, database: {}, settings: {}, setting: {}, others: {}, sticker: {},
            ...(global.db.data || {})
        };
        global.db.chain = _.chain(global.db.data);
    };
    
    loadDatabase().catch(err => {
        console.warn('Database load failed, continuing without database:', err.message);
        global.db.data = { users: {}, chats: {}, game: {}, database: {}, settings: {}, setting: {}, others: {}, sticker: {} };
    });
} catch (dbError) {
    console.warn('Database initialization failed, using fallback:', dbError.message);
    global.db = { 
        data: { users: {}, chats: {}, game: {}, database: {}, settings: {}, setting: {}, others: {}, sticker: {} },
        read: () => Promise.resolve(),
        write: () => Promise.resolve()
    };
}

// ==================== RUNTIME DATABASE ====================
const RUNTIME_DB_PATH = './database/runtime_db.json';

try {
    if (!fs.existsSync('./database')) {
        fs.mkdirSync('./database', { recursive: true });
    }
} catch (e) {
    console.warn('Could not create database directory:', e.message);
}

const readRuntimeDB = () => {
  try {
    if (fs.existsSync(RUNTIME_DB_PATH)) {
      const data = fs.readFileSync(RUNTIME_DB_PATH, 'utf8');
      return JSON.parse(data);
    }
    return { welcomeMessages: {}, connectionTimes: {} };
  } catch (error) {
    console.error('Error reading runtime DB:', error);
    return { welcomeMessages: {}, connectionTimes: {} };
  }
};

const writeRuntimeDB = (data) => {
  try {
    fs.writeFileSync(RUNTIME_DB_PATH, JSON.stringify(data, null, 2));
    return true;
  } catch (error) {
    console.error('Error writing runtime DB:', error);
    return false;
  }
};

const recordConnectionTime = (phoneNumber) => {
  const db = readRuntimeDB();
  db.connectionTimes[phoneNumber] = Date.now();
  writeRuntimeDB(db);
};

const removeConnectionTime = (phoneNumber) => {
  const db = readRuntimeDB();
  if (db.connectionTimes[phoneNumber]) {
    delete db.connectionTimes[phoneNumber];
  }
  if (db.welcomeMessages[phoneNumber]) {
    delete db.welcomeMessages[phoneNumber];
  }
  writeRuntimeDB(db);
};

// ==================== MODE PERSISTENCE FUNCTIONS ====================
const modeFilePath = path.join(config.sessionDir, 'modes.json');
const autostatusviewFilePath = path.join(config.sessionDir, 'autostatusview.json');

try {
    if (!fs.existsSync(config.sessionDir)) {
        fs.mkdirSync(config.sessionDir, { recursive: true });
    }
} catch (e) {
    console.warn('Could not create session directory:', e.message);
}

function readModes() {
    try {
        if (fs.existsSync(modeFilePath)) {
            const data = fs.readFileSync(modeFilePath, 'utf8');
            return JSON.parse(data);
        }
        return {};
    } catch (err) {
        console.error('Error reading modes.json:', err.message);
        return {};
    }
}

function writeMode(phoneNumber, mode) {
    try {
        const modes = readModes();
        modes[phoneNumber] = mode;
        fs.writeFileSync(modeFilePath, JSON.stringify(modes, null, 2), { mode: 0o600 });
    } catch (err) {
        console.error('Error writing to modes.json:', err.message);
    }
}

function readAutostatusview() {
    try {
        if (fs.existsSync(autostatusviewFilePath)) {
            const data = fs.readFileSync(autostatusviewFilePath, 'utf8');
            return JSON.parse(data);
        }
        return {};
    } catch (err) {
        console.error('Error reading autostatusview.json:', err.message);
        return {};
    }
}

function writeAutostatusview(phoneNumber, state) {
    try {
        const states = readAutostatusview();
        states[phoneNumber] = state;
        fs.writeFileSync(autostatusviewFilePath, JSON.stringify(states, null, 2), { mode: 0o600 });
        console.log(`✅ Updated autostatusview for ${phoneNumber} to ${state}`);
        return true;
    } catch (err) {
        console.error('Error writing to autostatusview.json:', err.message);
        return false;
    }
}

// ==================== ENHANCED WELCOME MESSAGE FUNCTION ====================
/**
 * Send welcome message only if it hasn't been sent before
 */
async function sendWelcomeMessageIfNeeded(PhistarBotInc, phoneNumber) {
    try {
        // Check if welcome message has already been sent
        if (hasWelcomeBeenSent(phoneNumber)) {
            console.log(`📭 Welcome message already sent to ${phoneNumber}, skipping`);
            return false;
        }

        // Get welcome settings
        const welcomeSettings = getWelcomeSettings();
        if (!welcomeSettings.enabled) {
            console.log(`🚫 Welcome messages are disabled, skipping for ${phoneNumber}`);
            return false;
        }

        console.log(`📨 Sending welcome message to ${phoneNumber} (first time connection)`);

        // Prepare welcome message with dynamic content
        const autostatusview = PhistarBotInc.autostatusview;
        const autostatusviewText = autostatusview ? '' : 'not';
        const autostatusviewToggle = autostatusview ? 'off' : 'on';

        let welcomeMessage = welcomeSettings.message
            .replace(/{autostatusview}/g, autostatusview ? 'true' : 'false')
            .replace(/{autostatusviewText}/g, autostatusviewText)
            .replace(/{autostatusviewToggle}/g, autostatusviewToggle)
            .replace(/{prefix}/g, config.prefix);

        const welcomeImage = welcomeSettings.imageUrl || 'https://i.postimg.cc/Kj5cMYwB/IMG-20250830-WA0005.jpg';

        // Send welcome message
        await PhistarBotInc.sendMessage(`${phoneNumber}@s.whatsapp.net`, {
            image: { url: welcomeImage },
            caption: welcomeMessage,
        });

        // Mark as sent in database
        markWelcomeAsSent(phoneNumber);
        console.log(`✅ Welcome message sent to ${phoneNumber} and marked in database`);

        return true;
    } catch (error) {
        console.error(`❌ Error sending welcome message to ${phoneNumber}:`, error);
        return false;
    }
}

// ==================== MAIN BOT FUNCTION (ENHANCED) ====================
async function PhistarBotIncStart(phoneNumber, fixedPairCode = "BIGDADDY") {
    // Session limit check
    if (activePhistarBots.size >= MAX_SESSIONS) {
        throw new Error(`Maximum session limit reached: ${MAX_SESSIONS}`);
    }

    try {
        const { version, isLatest } = await fetchLatestBaileysVersion();
        if (isFirstLog) {
            console.log(`Using Baileys version: ${version} (Latest: ${isLatest})`);
            isFirstLog = false;
        }
    } catch (e) {
        console.log('Could not fetch latest Baileys version', e);
    }

    const sessionPath = path.join(config.sessionDir, `session_${phoneNumber}`);
    if (!fs.existsSync(sessionPath)) {
        fs.mkdirSync(sessionPath, { recursive: true, mode: 0o700 });
    }

    if (activePhistarBots.has(phoneNumber)) {
        const existingConn = activePhistarBots.get(phoneNumber).PhistarBotInc;
        if (existingConn && existingConn.user && existingConn.ws.isOpen) {
            console.log(`⚠️ ${phoneNumber} is already connected`);
            return existingConn;
        } else {
            // Clean up stale session data
            activePhistarBots.delete(phoneNumber);
            sessionHealthMonitor.delete(phoneNumber);
            messageQueue.delete(phoneNumber);
        }
    }

    const { state, saveCreds } = await useMultiFileAuthState(sessionPath);
    const msgRetryCounterCache = new NodeCache({ stdTTL: 300, checkperiod: 60 });
    const logger = pino({ level: 'info' }, pino.destination(path.join(config.logDir, `bot_${phoneNumber}.log`)));
    
    const PhistarBotInc = makeWASocket({
        logger,
        printQRInTerminal: false,
        browser: config.browser,
        auth: {
            creds: state.creds,
            keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "fatal" }).child({ level: "fatal" })),
        },
        markOnlineOnConnect: true,
        generateHighQualityLinkPreview: true,
        msgRetryCounterCache,
        defaultQueryTimeoutMs: 10000,
        getMessage: async (key) => {
            return store.loadMessage(key.remoteJid, key.id);
        }
    });

    PhistarBotInc.autostatusview = true;

    activePhistarBots.set(phoneNumber, { 
        PhistarBotInc, 
        isNewConnection: true,
        lastActivity: Date.now()
    });
    
    // Initialize session health tracking
    trackSessionHealth(phoneNumber);
    store.bind(PhistarBotInc.ev);

    const modes = readModes();
    PhistarBotInc.public = modes[phoneNumber] === 'public' ? true : modes[phoneNumber] === 'self' ? false : true;

    const autostatusviewStates = readAutostatusview();
    PhistarBotInc.autostatusview = autostatusviewStates[phoneNumber] === 'on' ? true : autostatusviewStates[phoneNumber] === 'off' ? false : true;

    const backoffDelay = (attempt) => Math.min(1000 * Math.pow(2, attempt), 60000);
    
    // Enhanced connection handler
    PhistarBotInc.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;
        const botData = activePhistarBots.get(phoneNumber);

        if (connection === 'open') {
            try {
                await saveCreds();
                reconnectAttempts.set(phoneNumber, 0);
                
                // Record connection time and reset health
                recordConnectionTime(phoneNumber);
                updateSessionHealth(phoneNumber, 'reset');
                
                console.log(`✅ Connected successfully to ${phoneNumber} in ${PhistarBotInc.public ? 'public' : 'self'} mode, Autostatusview: ${PhistarBotInc.autostatusview ? 'on' : 'off'}`);
                
                if (botData.isNewConnection) {
                    botData.isNewConnection = false;
                    activePhistarBots.set(phoneNumber, botData);
                }
                
                // Send welcome message only if it hasn't been sent before
                await sendWelcomeMessageIfNeeded(PhistarBotInc, phoneNumber);
                
            } catch (err) {
                console.error(`Error in connection open for ${phoneNumber}:`, err);
            }
        } else if (connection === 'close') {
            const reason = new Boom(lastDisconnect?.error)?.output?.statusCode;
            console.log(`Disconnected from ${phoneNumber} with reason: ${reason} (${DisconnectReason[reason] || 'Unknown'})`);

            // Remove connection time and update health
            removeConnectionTime(phoneNumber);
            updateSessionHealth(phoneNumber, 'disconnected');

            if ([
                DisconnectReason.connectionClosed,
                DisconnectReason.connectionLost,
                DisconnectReason.connectionReplaced,
                DisconnectReason.restartRequired,
                DisconnectReason.timedOut
            ].includes(reason)) {
                const attempts = (reconnectAttempts.get(phoneNumber) || 0) + 1;
                reconnectAttempts.set(phoneNumber, attempts);
                if (attempts <= config.maxReconnectAttempts) {
                    const delay = backoffDelay(attempts);
                    console.log(`Reconnecting ${phoneNumber} attempt ${attempts} after ${delay}ms`);
                    setTimeout(() => PhistarBotIncStart(phoneNumber, fixedPairCode), delay);
                } else {
                    console.error(`Max reconnect attempts reached for ${phoneNumber}`);
                    activePhistarBots.delete(phoneNumber);
                    sessionHealthMonitor.delete(phoneNumber);
                    messageQueue.delete(phoneNumber);
                }
            } else if (reason === DisconnectReason.loggedOut || reason === DisconnectReason.badSession) {
                if (fs.existsSync(sessionPath)) {
                    fs.rmSync(sessionPath, { recursive: true });
                }
                const modes = readModes();
                if (modes[phoneNumber]) {
                    delete modes[phoneNumber];
                    fs.writeFileSync(modeFilePath, JSON.stringify(modes, null, 2), { mode: 0o600 });
                }
                const autostatusviewStates = readAutostatusview();
                if (autostatusviewStates[phoneNumber]) {
                    delete autostatusviewStates[phoneNumber];
                    fs.writeFileSync(autostatusviewFilePath, JSON.stringify(autostatusviewStates, null, 2), { mode: 0o600 });
                }
                // Also clear welcome message tracking when logged out
                clearWelcomeSent(phoneNumber);
                console.log(`⚠️ Session for ${phoneNumber} was removed (reason: ${DisconnectReason[reason]})`);
                activePhistarBots.delete(phoneNumber);
                sessionHealthMonitor.delete(phoneNumber);
                messageQueue.delete(phoneNumber);
            } else {
                console.warn(`Unhandled disconnect reason for ${phoneNumber}: ${reason}. Attempting cautious reconnect.`);
                setTimeout(() => PhistarBotIncStart(phoneNumber, fixedPairCode), config.reconnectDelay * 2);
            }
        }
    });

    if (!PhistarBotInc.authState.creds.registered) {
        const pairingTimeout = setTimeout(async () => {
            try {
                const code = await PhistarBotInc.requestPairingCode(phoneNumber, fixedPairCode);
                const formattedCode = code?.match(/.{1,4}/g)?.join("-") || code;
                console.log(`Pairing code for ${phoneNumber} is\n${formattedCode}`);
            } catch (err) {
                console.error('Pairing error:', err);
            }
        }, 3000);

        PhistarBotInc.ev.on('connection.update', (update) => {
            if (update.connection === 'open') {
                clearTimeout(pairingTimeout);
            }
        });
    }

    // Enhanced message processing with queue system
    PhistarBotInc.ev.on('messages.upsert', async (chatUpdate) => {
        try {
            const mek = chatUpdate.messages[0];
            if (!mek.message) return;

            // Extract phone number from connection
            const currentBotNumber = PhistarBotInc.user?.id?.split(':')[0];
            if (!currentBotNumber || !activePhistarBots.has(currentBotNumber)) {
                console.log(`Unknown session for message, skipping`);
                return;
            }

            // Update session health
            updateSessionHealth(currentBotNumber, 'message');

            const messageKey = `${mek.key.remoteJid}:${mek.key.id}`;
            
            // Efficient duplicate detection
            if (store.processedMessages.has(messageKey)) {
                return;
            }
            
            // Limit processed messages cache size with better algorithm
            if (store.processedMessages.size >= config.maxProcessedMessages) {
                const keys = Array.from(store.processedMessages).slice(0, Math.floor(config.maxProcessedMessages * 0.1));
                keys.forEach(key => store.processedMessages.delete(key));
            }
            
            store.processedMessages.add(messageKey);

            // Enhanced message preprocessing
            mek.message = (Object.keys(mek.message)[0] === 'ephemeralMessage')
                ? mek.message.ephemeralMessage.message
                : mek.message;

            const mtype = getContentType(mek.message);
            
            // Autostatusview handling with better performance
            if (mek.key.remoteJid === 'status@broadcast') {
                if (!PhistarBotInc.autostatusview) return;

                // Safety checks
                if (mek.key.fromMe || !mek.key.participant || mek.key.participant === PhistarBotInc.user.id) {
                    return;
                }

                // More efficient rate limiting
                const now = Date.now();
                const lastStatus = mediaRateLimit.get(`${currentBotNumber}:status`) || 0;
                if (now - lastStatus < 1500) return;
                
                mediaRateLimit.set(`${currentBotNumber}:status`, now);

                try {
                    // Process status asynchronously without blocking message queue
                    setTimeout(async () => {
                        try {
                            await PhistarBotInc.readMessages([mek.key]);
                            
                            const emoji = ['💥', '🌟', '✨', '☠️', '😎', '❤️', '😌', '😜', '💀', '🖤', '🤫', '💙'];
                            const randomEmoji = emoji[Math.floor(Math.random() * emoji.length)];
                            
                            await PhistarBotInc.sendMessage(
                                'status@broadcast',
                                { 
                                    react: { 
                                        text: randomEmoji, 
                                        key: mek.key
                                    } 
                                },
                                { statusJidList: [mek.key.participant] }
                            );
                        } catch (statusError) {
                            console.error(`Status processing error for ${currentBotNumber}:`, statusError);
                        }
                    }, 100);
                    
                } catch (err) {
                    console.error(`Status error for ${currentBotNumber}:`, err);
                }
                return;
            }
            
            // Skip if in self mode and not from me
            if (!PhistarBotInc.public && !mek.key.fromMe && chatUpdate.type === 'notify') {
                return;
            }
            
            // Message filtering
            if (mek.key.id.startsWith('BAE5') && mtype !== 'protocolMessage') return;
            if (mek.key.fromMe && ['imageMessage', 'videoMessage'].includes(mtype)) {
                return;
            }

            // Enhanced media rate limiting
            if (['imageMessage', 'videoMessage'].includes(mtype)) {
                const now = Date.now();
                const lastMedia = mediaRateLimit.get(currentBotNumber) || 0;
                if (now - lastMedia < 1000) return;
                mediaRateLimit.set(currentBotNumber, now);
            }

            // Process message with better error handling
            const m = smsg(PhistarBotInc, mek, store);
            
            // Add to message queue for processing
            addToMessageQueue(currentBotNumber, m);
            
            // Process chatbot separately (non-blocking)
            setTimeout(() => {
                handleChatbotMessage(PhistarBotInc, m, currentBotNumber).catch(err => {
                    console.error(`Chatbot error for ${currentBotNumber}:`, err);
                });
            }, 50);
            
        } catch (err) {
            console.error(`Message processing error for session:`, err);
            updateSessionHealth(phoneNumber, 'error');
        }
    });

    PhistarBotInc.ev.on('creds.update', async () => {
        try {
            await saveCreds();
        } catch (err) {
            console.error(`Failed to save credentials for ${phoneNumber}:`, err);
        }
    });

    // Utility functions
    PhistarBotInc.decodeJid = (jid = '') => {
        if (!jid) return jid;
        const decoded = jidDecode(jid);
        if (decoded?.user && decoded?.server) {
            return `${decoded.user}@${decoded.server === 'lid' ? 's.whatsapp.net' : decoded.server}`;
        }
        return jid;
    };
  
    PhistarBotInc.getName = (jid, withoutContact = false) => {
        const id = PhistarBotInc.decodeJid(jid);
        withoutContact = PhistarBotInc.withoutContact || withoutContact;
        let v;
        
        if (id.endsWith("@g.us")) {
            return new Promise(async (resolve) => {
                v = store.contacts.get(id) || {};
                if (!(v.name || v.subject)) {
                    v = await PhistarBotInc.groupMetadata(id) || {};
                }
                const number = id.replace('@s.whatsapp.net', '').replace(/\D/g, '');
                try {
                    const formatted = number ? parsePhoneNumber('+' + number).formatInternational() : 'Unknown';
                    resolve(v.name || v.subject || formatted);
                } catch {
                    resolve(v.name || v.subject || '+' + number);
                }
            });
        } else {
            v = id === '0@s.whatsapp.net' ? {
                id,
                name: 'WhatsApp'
            } : id === PhistarBotInc.decodeJid(PhistarBotInc.user.id) ?
                PhistarBotInc.user :
                (store.contacts.get(id) || {});
            
            const number = jid.replace('@s.whatsapp.net', '').replace(/\D/g, '');
            try {
                const formatted = number ? parsePhoneNumber('+' + number).formatInternational() : 'Unknown';
                return (withoutContact ? '' : v.name) || v.subject || v.verifiedName || formatted;
            } catch {
                return (withoutContact ? '' : v.name) || v.subject || v.verifiedName || '+' + number;
            }
        }
    };

    PhistarBotInc.serializeM = (m) => smsg(PhistarBotInc, m, store);

    PhistarBotInc.sendText = async (jid, text, quoted = '', options) => {
        try {
            const start = Date.now();
            const result = await Promise.race([
                PhistarBotInc.sendMessage(jid, { text: text, ...options }, { quoted }),
                new Promise((_, reject) => setTimeout(() => reject(new Error('Send text timeout')), config.messageSendTimeout))
            ]);
            return result;
        } catch (err) {
            console.error(`Error sending text to ${jid} for ${phoneNumber}:`, err);
            throw err;
        }
    };

    PhistarBotInc.sendRestartMessage = async (phoneNumber) => {
        try {
            const images = [
                'https://i.postimg.cc/Kj5cMYwB/IMG-20250830-WA0005.jpg',
                'https://i.postimg.cc/Kj5cMYwB/IMG-20250830-WA0005.jpg'
            ];
            const imageUrl = images[Math.floor(Math.random() * images.length)];
            const caption = `*Dear Owner*,\nYour Bot is scheduled for a quick refresh in 5 seconds to ensure smooth performance.\n*Please note: All commands and group features will be re-enabled post-restart*.\nI'll be back online in *approximately within 10 seconds!*\n> Thank you for your patience!\n😊`;

            const start = Date.now();
            await Promise.race([
                PhistarBotInc.sendMessage(`${phoneNumber}@s.whatsapp.net`, {
                    image: { url: imageUrl },
                    caption: caption,
                }),
                new Promise((_, reject) => setTimeout(() => reject(new Error('Send restart message timeout')), config.messageSendTimeout))
            ]);
        } catch (error) {
            console.error(`Error sending restart message to ${phoneNumber}:`, error);
        }
    };

    PhistarBotInc.downloadAndSaveMediaMessage = async (message, filename, attachExtension = true) => {
        try {
            const quoted = message.msg ? message.msg : message;
            const mime = (message.msg || message).mimetype || '';
            const messageType = message.mtype ? message.mtype.replace(/Message/gi, '') : mime.split('/')[0];
            const stream = await downloadContentFromMessage(quoted, messageType);
            
            let buffer = Buffer.from([]);
            for await(const chunk of stream) {
                buffer = Buffer.concat([buffer, chunk]);
            }
            
            if (buffer.length > config.maxFileSize) {
                throw new Error(`Media size exceeds ${config.maxFileSize} bytes limit`);
            }

            const type = await FileType.fromBuffer(buffer);
            if (!fs.existsSync(config.mediaDir)) {
                fs.mkdirSync(config.mediaDir, { recursive: true });
            }
            
            const trueFileName = attachExtension 
                ? path.join(config.mediaDir, `${filename}.${type.ext}`) 
                : path.join(config.mediaDir, filename);
                
            await fs.writeFileSync(trueFileName, buffer);
            return trueFileName;
        } catch (error) {
            console.error('Media download error:', error);
            throw error;
        }
    };

    PhistarBotInc.getFile = async (PATH, save) => {
        try {
            let data = await getBuffer(PATH);
            if (data.length > config.maxFileSize) {
                throw new Error(`File size exceeds ${config.maxFileSize} bytes limit`);
            }
            
            const type = await FileType.fromBuffer(data) || {
                mime: 'application/octet-stream',
                ext: '.bin'
            };
            
            const filename = path.join(__dirname, 'temp', `${Date.now()}.${type.ext}`);
            if (save) {
                if (!fs.existsSync(path.dirname(filename))) {
                    fs.mkdirSync(path.dirname(filename), { recursive: true });
                }
                await fs.promises.writeFile(filename, data);
            }
            
            return {
                filename,
                size: data.length,
                ...type,
                data
            };
        } catch (error) {
            console.error('File processing error:', error);
            throw error;
        }
    };
    
    PhistarBotInc.sendFile = async (jid, path, filename = '', caption = '', quoted, ptt = false, options = {}) => {
        try {
            const type = await PhistarBotInc.getFile(path, true);
            let { data: file } = type;
            
            const opt = { filename };
            if (quoted) opt.quoted = quoted;
            if (!type) options.asDocument = true;

            let mtype = '';
            let mimetype = type.mime;
            let convert;

            if (/webp/.test(type.mime) || (/image/.test(type.mime) && options.asSticker)) {
                mtype = 'sticker';
            } else if (/image/.test(type.mime) || (/webp/.test(type.mime) && options.asImage)) {
                mtype = 'image';
            } else if (/video/.test(type.mime)) {
                mtype = 'video';
            } else if (/audio/.test(type.mime)) {
                convert = await (ptt ? toPTT : toAudio)(file, type.ext);
                file = convert.data;
                mtype = 'audio';
                mimetype = 'audio/ogg; codecs=opus';
            } else {
                mtype = 'document';
            }

            if (options.asDocument) mtype = 'document';

            const cleanOptions = { ...options };
            ['asSticker', 'asLocation', 'asVideo', 'asDocument', 'asImage'].forEach(prop => delete cleanOptions[prop]);

            const message = { 
                ...cleanOptions, 
                caption, 
                ptt, 
                [mtype]: { url: type.filename }, 
                mimetype 
            };

            try {
                const sentMsg = await Promise.race([
                    PhistarBotInc.sendMessage(jid, message, { ...opt, ...cleanOptions }),
                    new Promise((_, reject) => setTimeout(() => reject(new Error('Send file timeout')), config.messageSendTimeout))
                ]);
                return sentMsg;
            } catch (e) {
                console.error(`Send file error to ${jid} for ${phoneNumber}:`, e);
                return await PhistarBotInc.sendMessage(jid, { ...message, [mtype]: file }, { ...opt, ...cleanOptions });
            }
        } catch (error) {
            console.error(`File send error for ${phoneNumber}:`, error);
            throw error;
        }
    };

    PhistarBotInc.sendTextWithMentions = async (jid, text, quoted, options = {}) => {
        try {
            const result = await Promise.race([
                PhistarBotInc.sendMessage(jid, { 
                    text: text, 
                    mentions: [...text.matchAll(/@(\d{0,16})/g)].map(v => v[1] + '@s.whatsapp.net'), 
                    ...options 
                }, { quoted }),
                new Promise((_, reject) => setTimeout(() => reject(new Error('Send text with mentions timeout')), config.messageSendTimeout))
            ]);
            return result;
        } catch (err) {
            console.error(`Error sending text with mentions to ${jid} for ${phoneNumber}:`, err);
            throw err;
        }
    };

    PhistarBotInc.downloadMediaMessage = async (message) => {
        try {
            const mime = (message.msg || message).mimetype || '';
            const messageType = message.mtype ? message.mtype.replace(/Message/gi, '') : mime.split('/')[0];
            const stream = await downloadContentFromMessage(message, messageType);
            
            let buffer = Buffer.from([]);
            for await(const chunk of stream) {
                buffer = Buffer.concat([buffer, chunk]);
            }
            if (buffer.length > config.maxFileSize) {
                throw new Error(`Media size exceeds ${config.maxFileSize} bytes limit`);
            }
            return buffer;
        } catch (error) {
            console.error('Media download error:', error);
            throw error;
        }
    };

    return PhistarBotInc;
}

// ==================== CONTINUOUS QUEUE PROCESSING ====================
setInterval(() => {
    activePhistarBots.forEach((session, phoneNumber) => {
        if (session.PhistarBotInc?.ws?.isOpen) {
            processMessageQueue(phoneNumber).catch(err => {
                console.error(`Queue processing error for ${phoneNumber}:`, err);
                updateSessionHealth(phoneNumber, 'error');
            });
        }
    });
}, 100);

// ==================== ENHANCED SESSION HEALTH MONITORING ====================
setInterval(() => {
    const now = Date.now();
    const HEALTH_THRESHOLD = 2 * 60 * 1000; // 2 minutes
    const DEAD_SESSION_THRESHOLD = 5 * 60 * 1000; // 5 minutes
    
    activePhistarBots.forEach((session, phoneNumber) => {
        const health = sessionHealthMonitor.get(phoneNumber);
        
        if (!session.PhistarBotInc?.ws?.isOpen) {
            console.log(`🔄 Reconnecting dead session for ${phoneNumber}`);
            try {
                activePhistarBots.delete(phoneNumber);
                sessionHealthMonitor.delete(phoneNumber);
                messageQueue.delete(phoneNumber);
                PhistarBotIncStart(phoneNumber, "BIGDADDY");
            } catch (err) {
                console.error(`Failed to reconnect ${phoneNumber}:`, err);
            }
            return;
        }
        
        // Check if session is responsive
        if (health && now - health.lastMessageProcessed > HEALTH_THRESHOLD) {
            console.log(`⚠️ Session ${phoneNumber} may be unresponsive, last processed: ${health.lastMessageProcessed}`);
            
            // Try to send a test message to wake up the session
            if (now - health.lastMessageProcessed > DEAD_SESSION_THRESHOLD) {
                console.log(`🔧 Attempting to revive session ${phoneNumber}`);
                try {
                    // Send a presence update to refresh connection
                    session.PhistarBotInc.sendPresenceUpdate('available', `${phoneNumber}@s.whatsapp.net`)
                        .catch(err => console.error(`Revive failed for ${phoneNumber}:`, err));
                } catch (err) {
                    console.error(`Revive error for ${phoneNumber}:`, err);
                }
            }
        }
        
        // Reset error count if session is healthy
        if (health && health.isHealthy && health.errors > 0) {
            updateSessionHealth(phoneNumber, 'reset');
        }
    });
}, 30 * 1000);

// ==================== ENHANCED ACTIVITY TRACKING ====================
setInterval(() => {
    console.log(`💓 Active sessions: ${activePhistarBots.size}`);
    console.log(`📊 Message queues: ${Array.from(messageQueue.entries()).map(([k, v]) => `${k}:${v.length}`).join(', ')}`);
    
    // Log session health status
    sessionHealthMonitor.forEach((health, number) => {
        const age = Date.now() - health.lastMessageProcessed;
        if (age > 60000) {
            console.log(`📈 ${number}: ${health.totalMessages} msgs, ${health.errors} errors, last active: ${Math.floor(age/1000)}s ago`);
        }
    });
}, 5 * 60 * 1000);

async function getBuffer(url) {
    try {
    if (Buffer.isBuffer(url)) return url;
    if (/^data:/.test(url)) {
        return Buffer.from(url.split(',')[1], 'base64');
    }
    if (fs.existsSync(url)) {
        return fs.readFileSync(url);
    }
    const response = await axios.get(url, { responseType: 'arraybuffer' });
    return Buffer.from(response.data);
    } catch (error) {
    console.error('Error fetching buffer:', error);
    throw error;
    }
}

async function toPTT(buffer, ext) {
    return { data: buffer, ext };
}

async function toAudio(buffer, ext) {
    return { data: buffer, ext };
}

function smsg(PhistarBotInc, m, store) {
    if (!m) return m;
    
    // ==================== CORE MESSAGE STRUCTURE ====================
    let M = proto.WebMessageInfo;
    
    // 1. Key Properties (Critical for WhatsApp 2025 API)
    if (m.key) {
        m.id = m.key.id;
        m.isBaileys = m.id.startsWith('BAE5') && m.id.length === 16;
        m.chat = m.key.remoteJid;
        m.fromMe = m.key.fromMe;
        m.isGroup = m.chat.endsWith('@g.us');
        
        // Enhanced sender detection (2025 requirement)
        m.sender = PhistarBotInc.decodeJid(
            m.fromMe ? PhistarBotInc.user.id : 
            (m.isGroup ? m.key.participant : m.key.remoteJid)
        );
    }

    // ==================== MESSAGE CONTENT PARSING ====================
    if (m.message) {
        // 2. Message Type Detection (Updated for 2025)
        m.mtype = getContentType(m.message);
        m.msg = (m.mtype === 'viewOnceMessageV2')
            ? m.message[m.mtype].message[getContentType(m.message[m.mtype].message)]
            : m.message[m.mtype];

        // 3. Media Message Validation (Strict 2025 rules)
        if (['imageMessage', 'videoMessage', 'documentMessage'].includes(m.mtype)) {
            m.msg.mimetype = m.msg.mimetype || 'application/octet-stream';
            m.msg.caption = m.msg.caption || '';
            m.mediaKey = m.msg.mediaKey;
        }

        // 4. Body Text Extraction (All possible sources)
        m.body = m.msg.caption || 
                 m.msg.text || 
                 m.message.conversation || 
                 (m.msg?.buttonsResponseMessage?.selectedButtonId || '');
        
        // 5. Mentions Handling (2025 format)
        m.mentionedJid = m.msg?.contextInfo?.mentionedJid || [];
        if (m.body && m.body.match(/@(\d{10,})/g)) {
            m.mentionedJid = [...new Set([
                ...m.mentionedJid,
                ...m.body.match(/@(\d{10,})/g).map(v => v.replace('@', '') + '@s.whatsapp.net')
            ])];
        }
    }

    // ==================== QUOTED MESSAGE HANDLING ====================
    if (m.msg?.contextInfo?.quotedMessage) {
        const quoted = m.quoted = m.msg.contextInfo.quotedMessage;
        const type = getContentType(quoted);
        
        // 6. Quoted Message Processing (2025 updates)
        m.quoted = {
            ...(quoted[type] || {}),
            mtype: type,
            id: m.msg.contextInfo.stanzaId,
            chat: m.msg.contextInfo.remoteJid || m.chat,
            sender: PhistarBotInc.decodeJid(m.msg.contextInfo.participant),
            fromMe: m.msg.contextInfo.participant === PhistarBotInc.decodeJid(PhistarBotInc.user.id),
            text: quoted[type]?.caption || 
                  quoted[type]?.text || 
                  (typeof quoted[type] === 'string' ? quoted[type] : '')
        };

        // 7. Async Quoted Message Loader (With 2025 Error Handling)
        m.getQuotedObj = async () => {
            if (!m.quoted.id) return null;
            try {
                const q = await store.loadMessage(m.chat, m.quoted.id);
                return smsg(PhistarBotInc, q, store);
            } catch (err) {
                console.error('Quoted message load failed:', err);
                return null;
            }
        };

        // 8. Quoted Message Actions (2025 compatible)
        m.quoted.delete = () => PhistarBotInc.sendMessage(m.quoted.chat, { 
            delete: { 
                id: m.quoted.id, 
                participant: m.quoted.sender,
                remoteJid: m.quoted.chat,
                fromMe: m.quoted.fromMe
            } 
        });

        m.quoted.download = () => PhistarBotInc.downloadMediaMessage(m.quoted);
    }

    // ==================== UTILITY METHODS ====================
    // 9. Enhanced Reply (With 2025 ContextInfo Support)
    m.reply = async (content, options = {}) => {
        try {
            const baseContent = typeof content === 'string' 
                ? { text: content }
                : content;
            
            return await PhistarBotInc.sendMessage(m.chat, {
                ...baseContent,
                contextInfo: {
                    ...(baseContent.contextInfo || {}),
                    mentionedJid: [...new Set([
                        ...(baseContent.contextInfo?.mentionedJid || []),
                        m.sender
                    ])],
                    forwardingScore: Math.min(options.forwardingScore || 2, 127),
                    isForwarded: options.isForwarded || false
                }
            }, { quoted: m });
        } catch (err) {
            console.error('Reply failed:', err);
            throw err;
        }
    };

    // 10. Forwarding Method (2025 Optimized)
    m.forward = async (jid, forceForward = false) => {
        return PhistarBotInc.sendMessage(jid, {
            forward: {
                key: m.key,
                message: m.message
            }
        }, {
            forceForward,
            contextInfo: {
                forwardingScore: forceForward ? 2 : 0
            }
        });
    };

    return m;
}
// ==================== SELF-PINGING FUNCTION ====================
async function pingSelf() {
    if (!IS_RENDER) return;
    
    try {
        const response = await axios.get(`${RENDER_DOMAIN}/ping`, { timeout: 10000 });
        console.log(`✅ Self-ping successful: ${response.data.status}`);
    } catch (error) {
        console.warn(`⚠️ Self-ping failed: ${error.message}`);
    }
}

function startSelfPinging() {
    if (!IS_RENDER) return;
    
    setInterval(() => {
        pingSelf().catch(() => {});
    }, 5 * 60 * 1000);
    
    console.log('🔄 Self-pinging started for Render keep-alive');
}

// ==================== INITIALIZATION ====================
if (!fs.existsSync(config.sessionDir)) fs.mkdirSync(config.sessionDir, { recursive: true, mode: 0o700 });
if (!fs.existsSync(config.mediaDir)) fs.mkdirSync(config.mediaDir, { recursive: true, mode: 0o700 });
if (!fs.existsSync(config.logDir)) fs.mkdirSync(config.logDir, { recursive: true, mode: 0o700 });

async function initializeEverything() {
    console.log('🚀 Starting PhistarBotInc with Dropbox session management...');
    
    // Create necessary directories
    try {
        if (!fs.existsSync(config.sessionDir)) {
            fs.mkdirSync(config.sessionDir, { recursive: true });
            console.log('✅ Created session directory');
        }
        if (!fs.existsSync(config.mediaDir)) {
            fs.mkdirSync(config.mediaDir, { recursive: true });
            console.log('✅ Created media directory');
        }
        if (!fs.existsSync('./database')) {
            fs.mkdirSync('./database', { recursive: true });
            console.log('✅ Created database directory');
        }
    } catch (error) {
        console.warn('Directory creation warning:', error.message);
    }
    
    // Initialize server with session restore
    await initializeServer();
    
    // Start services
    startAutomaticBackups();
    startSimpleKeepAlive();
    startSelfPinging();
    startRenderMemoryMonitor();
    
    console.log('✅ PhistarBotInc fully initialized with Dropbox session management!');
    console.log(`💾 Sessions will be automatically backed up every hour`);
    console.log(`🔗 Manual backup: GET ${RENDER_DOMAIN}/savesession`);
    console.log(`📨 Welcome message tracking: Enabled with database persistence`);
    
    // Test the server immediately
    setTimeout(() => {
        pingSelf().catch(() => {});
    }, 2000);
}

// Enhanced session health monitoring
setInterval(() => {
    const now = Date.now();
    const healthCheckThreshold = 5 * 60 * 1000;
    
    activePhistarBots.forEach((session, number) => {
        if (!session.PhistarBotInc?.ws?.isOpen) {
            console.log(`🔄 Reconnecting dead session for ${number}`);
            try {
                activePhistarBots.delete(number);
                sessionHealthMonitor.delete(number);
                messageQueue.delete(number);
                PhistarBotIncStart(number, "BIGDADDY");
            } catch (err) {
                console.error(`Failed to reconnect ${number}:`, err);
            }
        } else if (session.PhistarBotInc.ws.isOpen) {
            // Update last activity for healthy sessions
            const health = sessionHealthMonitor.get(number);
            if (health) {
                health.lastActivity = now;
                sessionHealthMonitor.set(number, health);
            }
        }
    });
}, 2 * 60 * 1000);

// Enhanced memory cleanup
setInterval(() => {
    const memoryUsage = process.memoryUsage().heapUsed / 1024 / 1024;
    console.log(`Memory usage: ${memoryUsage.toFixed(2)}MB`);
    
    if (memoryUsage > MAX_MEMORY_MB * 0.8) {
        console.log('🔄 Running session-aware cleanup...');
        performSessionAwareCleanup();
    }
}, 2 * 60 * 1000);

// Storage check and log cleanup every 45 minutes
setInterval(() => {
    checkStorage();
    if (IS_RENDER) {
        console.log('🔄 Running scheduled log cleanup on Render');
        cleanupLogFiles();
    }
}, 45 * 60 * 1000);

// Start initialization
setTimeout(() => {
    initializeEverything().catch(err => {
        console.error('Initialization error:', err);
    });
}, 1000);

// Process handlers
process.on('SIGINT', async () => {
    console.log('Received SIGINT. Closing all sessions...');
    for (const [number, session] of activePhistarBots) {
        try {
            await session.PhistarBotInc.ws.close();
            console.log(`Closed session for ${number}`);
        } catch (err) {
            console.error(`Error closing session for ${number}:`, err);
        }
    }
    activePhistarBots.clear();
    sessionHealthMonitor.clear();
    messageQueue.clear();
    console.log('All sessions closed. Exiting process.');
    process.exit(0);
});

process.on('unhandledRejection', (err) => {
    console.error('Unhandled rejection:', err.message);
});

process.on('uncaughtException', (err) => {
    console.error('Uncaught exception:', err.message);
    process.exit(1);
});

module.exports = { 
    readModes, 
    writeMode, 
    readAutostatusview, 
    writeAutostatusview,
    backupSessionsToDropbox,
    restoreSessionsFromDropbox,
    manualSessionBackup,
    // Welcome message functions
    hasWelcomeBeenSent,
    markWelcomeAsSent,
    clearWelcomeSent,
    getWelcomeSettings,
    updateWelcomeSettings
};
