/* PhistarBotInc - ULTRA OPTIMIZED WhatsApp Bot for 100+ Sessions (COMPLETE) */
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
const QuickLRU = require('quick-lru');
const express = require('express');
const cron = require('node-cron');

// ==================== DROPBOX SESSION MANAGEMENT ====================
const { Dropbox } = require('dropbox');

// Dropbox OAuth 2.0 Configuration
const DROPBOX_APP_KEY = 'ho5ep3i58l3tvgu';
const DROPBOX_APP_SECRET = '9fy0w0pgaafyk3e';
const DROPBOX_REFRESH_TOKEN = 'Vjhcbg66GMgAAAAAAAAAARJPgSupFcZdyXFkXiFx7VP-oXv_64RQKmtTLUYfPtm3';

// ==================== ULTRA OPTIMIZED CONFIGURATION ====================
// Import token from external file
let prefixFromToken;
try {
    const tokenConfig = require('./token.js');
    prefixFromToken = tokenConfig.prefix;
    if (typeof prefixFromToken !== 'string') {
        prefixFromToken = '';
    }
} catch (error) {
    console.error('Error loading token.js file:', error.message);
    prefixFromToken = '';
}

const config = {
    prefix: prefixFromToken,
    ownerId: '6300694007',
    sessionDir: path.join(__dirname, 'phistar_sessions'),
    mediaDir: path.join(__dirname, 'phistar-media'),
    logDir: path.join(__dirname, 'logs'),
    
    // MEMORY OPTIMIZED SETTINGS
    maxFileSize: 25 * 1024 * 1024, // Reduced from 50MB
    reconnectDelay: 5000,
    maxReconnectAttempts: 3, // Reduced from 5
    
    // CRITICAL MEMORY OPTIMIZATIONS
    maxMessageCacheSize: 100, // Was 1000
    maxProcessedMessages: 300, // Was 5000
    maxMediaCacheAge: 5 * 60 * 1000, // Reduced from 30 minutes
    messageQueueSize: 15, // Was 100
    messageSendTimeout: 5000, // Reduced from 8000
    
    browser: Browsers.windows('Firefox'),
    
    // Dropbox backup settings (reduced frequency)
    dropboxBackupInterval: 2 * 60 * 60 * 1000, // 2 hours (was 1)
    dropboxMaxRetries: 2,
    dropboxRetryDelay: 3000
};

// ==================== RENDER DETECTION & SETTINGS ====================
const IS_RENDER = process.env.RENDER === 'true' || process.env.RENDER_EXTERNAL_URL !== undefined;
const PORT = process.env.PORT || 10000;
const MAX_MEMORY_MB = 450;
const MAX_SESSIONS = IS_RENDER ? 100 : 200;
const RENDER_DOMAIN = process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`;

// Auto-detect Render domain
function getShortDomainName() {
    if (!RENDER_DOMAIN) return 'local';
    let domain = RENDER_DOMAIN.replace(/^https?:\/\//, '');
    domain = domain.replace(/\.render\.com$/, '');
    domain = domain.replace(/\.onrender\.com$/, '');
    domain = domain.split('.')[0];
    return domain;
}
const SHORT_DOMAIN = getShortDomainName();

// ==================== OPTIMIZED GLOBAL STORES ====================
const store = {
    // OPTIMIZED: Use LRU cache instead of unlimited growth
    messages: new QuickLRU({ maxSize: 200 }),
    contacts: new QuickLRU({ maxSize: 500 }),
    groupMetadata: new QuickLRU({ maxSize: 100 }),
    
    // OPTIMIZED: Fixed size with TTL
    processedMessages: new QuickLRU({ 
        maxSize: 300,
        maxAge: 5 * 60 * 1000 // 5 minutes TTL
    }),
    
    loadMessage: async (jid, id) => {
        const key = `${jid}:${id}`;
        return store.messages.get(key) || null;
    },
    
    bind: (ev) => {
        ev.on('messages.upsert', ({ messages }) => {
            messages.forEach(msg => {
                const key = `${msg.key.remoteJid}:${msg.key.id}`;
                store.messages.set(key, msg);
            });
        });
    }
};

// ==================== OPTIMIZED SESSION MANAGEMENT ====================
const activePhistarBots = new Map();
const sessionHealthMonitor = new QuickLRU({ maxSize: 150 });
const messageQueue = new Map();
const commandCache = new NodeCache({ 
    stdTTL: 180,
    checkperiod: 120,
    maxKeys: 500
});
const reconnectAttempts = new QuickLRU({ maxSize: 100 });
const mediaRateLimit = new QuickLRU({ maxSize: 200, maxAge: 10 * 60 * 1000 });

// ==================== MEMORY OPTIMIZED SESSION CLASS ====================
class OptimizedSession {
    constructor(phoneNumber, socket) {
        this.phoneNumber = phoneNumber;
        this.socket = socket;
        this.isConnected = false;
        this.lastActivity = Date.now();
        this.messageCount = 0;
        this.mode = 'public';
        this.autostatusview = true;
        this.health = 'healthy';
        
        this.metadata = {
            connectedAt: Date.now(),
            lastBackup: 0,
            totalMessages: 0
        };
    }
    
    updateHealth(type = 'message') {
        this.lastActivity = Date.now();
        if (type === 'message') this.messageCount++;
    }
    
    toJSON() {
        return {
            phoneNumber: this.phoneNumber,
            isConnected: this.isConnected,
            lastActivity: this.lastActivity,
            messageCount: this.messageCount,
            health: this.health
        };
    }
}

// ==================== AGGRESSIVE MEMORY MANAGER ====================
class MemoryManager {
    constructor() {
        this.lastCleanup = Date.now();
        this.cleanupInterval = 30 * 1000;
        this.emergencyMode = false;
    }
    
    performCleanup() {
        const now = Date.now();
        const memoryUsage = process.memoryUsage();
        const heapUsedMB = memoryUsage.heapUsed / 1024 / 1024;
        
        console.log(`🧠 Memory: ${heapUsedMB.toFixed(2)}MB, Sessions: ${activePhistarBots.size}`);
        
        if (heapUsedMB > MAX_MEMORY_MB * 0.7) {
            this.runBasicCleanup();
        }
        
        if (heapUsedMB > MAX_MEMORY_MB * 0.8) {
            this.runAggressiveCleanup();
        }
        
        if (heapUsedMB > MAX_MEMORY_MB * 0.85) {
            this.activateEmergencyMode();
        }
        
        this.lastCleanup = now;
    }
    
    runBasicCleanup() {
        console.log('🔧 Running basic memory cleanup');
        
        store.processedMessages.purgeStale();
        mediaRateLimit.purgeStale();
        
        messageQueue.forEach((queue, number) => {
            if (queue.length > 10) {
                messageQueue.set(number, queue.slice(-10));
            }
        });
        
        const cacheKeys = commandCache.keys();
        if (cacheKeys.length > 300) {
            commandCache.flushAll();
        }
    }
    
    runAggressiveCleanup() {
        console.log('🚨 Running aggressive memory cleanup');
        
        messageQueue.forEach((queue, number) => {
            if (queue.length > 5) {
                messageQueue.set(number, queue.slice(-5));
            }
        });
        
        commandCache.flushAll();
        mediaRateLimit.clear();
        
        if (global.gc) {
            global.gc();
            console.log('🗑️ Forced garbage collection');
        }
    }
    
    activateEmergencyMode() {
        if (!this.emergencyMode) {
            console.log('🆘 ACTIVATING EMERGENCY MODE');
            this.emergencyMode = true;
            
            config.dropboxBackupInterval = 6 * 60 * 60 * 1000;
            config.maxMessageCacheSize = 50;
            
            messageQueue.clear();
            commandCache.flushAll();
            store.messages.clear();
            store.processedMessages.clear();
        }
    }
}

const memoryManager = new MemoryManager();

// ==================== OPTIMIZED MESSAGE QUEUE SYSTEM ====================
class OptimizedMessageQueue {
    constructor() {
        this.queues = new Map();
        this.processing = new Set();
    }
    
    add(phoneNumber, message) {
        if (!this.queues.has(phoneNumber)) {
            this.queues.set(phoneNumber, []);
        }
        
        const queue = this.queues.get(phoneNumber);
        
        const queueItem = {
            id: `${phoneNumber}:${Date.now()}:${Math.random().toString(36).substr(2, 6)}`,
            timestamp: Date.now(),
            body: message.body?.substring(0, 500),
            type: message.mtype,
            remoteJid: message.key?.remoteJid,
            fromMe: message.key?.fromMe,
            // Preserve original message for chatbot and other handlers
            originalMessage: message
        };
        
        queue.push(queueItem);
        
        if (queue.length > config.messageQueueSize) {
            queue.shift();
        }
    }
    
    async processQueue(phoneNumber) {
        if (this.processing.has(phoneNumber) || !this.queues.has(phoneNumber)) {
            return;
        }
        
        this.processing.add(phoneNumber);
        const queue = this.queues.get(phoneNumber);
        
        while (queue.length > 0) {
            const message = queue.shift();
            const session = activePhistarBots.get(phoneNumber);
            
            if (!session?.socket?.ws?.isOpen) {
                break;
            }
            
            try {
                // Process through main handler
                await BigDaddyHandler(session.socket, message.originalMessage, { messages: [message.originalMessage] }, store);
                updateSessionHealth(phoneNumber, 'processed');
                
                // Process chatbot if enabled
                await handleChatbotMessage(session.socket, message.originalMessage, phoneNumber);
                
            } catch (error) {
                console.error(`Queue error for ${phoneNumber}:`, error.message);
                updateSessionHealth(phoneNumber, 'error');
                
                message.retries = (message.retries || 0) + 1;
                if (message.retries < 2) {
                    queue.unshift(message);
                }
            }
            
            await new Promise(resolve => setTimeout(resolve, 50));
        }
        
        this.processing.delete(phoneNumber);
    }
}

const messageQueueManager = new OptimizedMessageQueue();

// ==================== SESSION HEALTH TRACKING ====================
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
        if (health.errors > 5) {
            health.isHealthy = false;
            health.connectionState = 'degraded';
        }
    } else if (type === 'reset') {
        health.errors = 0;
        health.isHealthy = true;
        health.connectionState = 'connected';
    }
    
    sessionHealthMonitor.set(phoneNumber, health);
}

// ==================== MODE PERSISTENCE FUNCTIONS ====================
const modeFilePath = path.join(config.sessionDir, 'modes.json');
const autostatusviewFilePath = path.join(config.sessionDir, 'autostatusview.json');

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
        return true;
    } catch (err) {
        console.error('Error writing to autostatusview.json:', err.message);
        return false;
    }
}

// ==================== WELCOME MESSAGE DATABASE ====================
const WELCOME_DB_PATH = path.join(__dirname, 'database', 'welcome_messages.json');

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
        }
    } catch (error) {
        console.error('❌ Error initializing welcome database:', error);
    }
}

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

function writeWelcomeDatabase(data) {
    try {
        fs.writeFileSync(WELCOME_DB_PATH, JSON.stringify(data, null, 2));
        return true;
    } catch (error) {
        console.error('❌ Error writing welcome database:', error);
        return false;
    }
}

function hasWelcomeBeenSent(phoneNumber) {
    const db = readWelcomeDatabase();
    return db.welcomeSent[phoneNumber] || false;
}

function markWelcomeAsSent(phoneNumber) {
    const db = readWelcomeDatabase();
    db.welcomeSent[phoneNumber] = {
        sent: true,
        timestamp: Date.now(),
        date: new Date().toISOString()
    };
    return writeWelcomeDatabase(db);
}

function clearWelcomeSent(phoneNumber) {
    const db = readWelcomeDatabase();
    if (db.welcomeSent[phoneNumber]) {
        delete db.welcomeSent[phoneNumber];
        return writeWelcomeDatabase(db);
    }
    return true;
}

function getWelcomeSettings() {
    const db = readWelcomeDatabase();
    return db.welcomeSettings || {};
}

function updateWelcomeSettings(newSettings) {
    const db = readWelcomeDatabase();
    db.welcomeSettings = { ...db.welcomeSettings, ...newSettings };
    return writeWelcomeDatabase(db);
}

initWelcomeDatabase();

// ==================== CHATBOT CONFIGURATION ====================
const CHATBOT_CONFIG_PATH = './database/chatbot_config.json';

const readChatbotConfig = () => {
  try {
    if (fs.existsSync(CHATBOT_CONFIG_PATH)) {
      const data = fs.readFileSync(CHATBOT_CONFIG_PATH, 'utf8');
      return JSON.parse(data);
    }
    return {};
  } catch (error) {
    console.error('Error reading chatbot config:', error);
    return {};
  }
};

const writeChatbotConfig = (data) => {
  try {
    fs.writeFileSync(CHATBOT_CONFIG_PATH, JSON.stringify(data, null, 2));
    return true;
  } catch (error) {
    console.error('Error writing chatbot config:', error);
    return false;
  }
};

const initChatbotConfig = (phoneNumber) => {
  const config = readChatbotConfig();
  if (!config[phoneNumber]) {
    config[phoneNumber] = {
      dm: false,
      group: false,
      enabled: false
    };
    writeChatbotConfig(config);
  }
  return config[phoneNumber];
};

const getChatbotConfig = (phoneNumber) => {
  const config = readChatbotConfig();
  return config[phoneNumber] || initChatbotConfig(phoneNumber);
};

const updateChatbotConfig = (phoneNumber, newConfig) => {
  const config = readChatbotConfig();
  config[phoneNumber] = { ...config[phoneNumber], ...newConfig };
  return writeChatbotConfig(config);
};

async function getChatGPTResponse(prompt) {
  try {
    const response = await axios.get(
      `https://api.giftedtech.co.ke/api/ai/gpt4?apikey=gifted&q=${encodeURIComponent(prompt)}`,
      { timeout: 15000 }
    );

    if (response.data && response.data.success) {
      return response.data.result;
    } else {
      throw new Error('API returned unsuccessful response');
    }
  } catch (error) {
    console.error("ChatGPT API Error:", error);
    throw new Error('Failed to get response from AI service');
  }
}

async function handleChatbotMessage(PhistarBotInc, m, phoneNumber) {
  try {
    const chatbotConfig = getChatbotConfig(phoneNumber);
    if (!chatbotConfig.enabled) return;

    const isGroup = m.key.remoteJid.endsWith('@g.us');
    
    if (isGroup && !chatbotConfig.group) return;
    if (!isGroup && !chatbotConfig.dm) return;

    if (m.key.fromMe) return;

    const prefix = config.prefix;
    if (prefix && m.body && m.body.startsWith(prefix)) return;

    if (!m.body || typeof m.body !== 'string') return;

    const now = Date.now();
    const lastResponse = mediaRateLimit.get(`${phoneNumber}:chatbot`) || 0;
    if (now - lastResponse < 2000) {
      console.log(`Rate limiting chatbot response for ${phoneNumber}`);
      return;
    }
    mediaRateLimit.set(`${phoneNumber}:chatbot`, now);

    await PhistarBotInc.sendPresenceUpdate('composing', m.key.remoteJid);

    const response = await getChatGPTResponse(m.body);

    await PhistarBotInc.sendMessage(m.key.remoteJid, { text: response }, { quoted: m });

    await PhistarBotInc.sendPresenceUpdate('paused', m.key.remoteJid);

  } catch (error) {
    console.error(`Chatbot error for ${phoneNumber}:`, error);
  }
}

// ==================== DATABASE SETUP ====================
let low;
let JSONFile;

try {
    low = require('lowdb');
    JSONFile = require('lowdb/adapters/JSONFile');
} catch (e) {
    console.warn('lowdb not found, using fallback');
    low = { Low: class Low { 
        constructor(adapter) { 
            this.data = { users: {}, chats: {}, game: {}, database: {}, settings: {}, setting: {}, others: {}, sticker: {} };
            this.read = () => Promise.resolve();
            this.write = () => Promise.resolve();
        }
    }};
    // Create a simple JSONFile replacement
    JSONFile = class JSONFile {
        constructor(filename) {
            this.filename = filename;
        }
        read() { 
            try {
                if (fs.existsSync(this.filename)) {
                    const data = fs.readFileSync(this.filename, 'utf8');
                    return Promise.resolve(JSON.parse(data));
                }
                return Promise.resolve({});
            } catch (e) {
                return Promise.resolve({});
            }
        }
        write(data) { 
            try {
                const dir = path.dirname(this.filename);
                if (!fs.existsSync(dir)) {
                    fs.mkdirSync(dir, { recursive: true });
                }
                fs.writeFileSync(this.filename, JSON.stringify(data, null, 2));
                return Promise.resolve();
            } catch (e) {
                return Promise.resolve();
            }
        }
    };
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

// ==================== OPTIMIZED PHISTAR BOT START ====================
async function PhistarBotIncStart(phoneNumber, fixedPairCode = "BIGDADDY") {
    const memoryUsage = process.memoryUsage();
    const heapUsedMB = memoryUsage.heapUsed / 1024 / 1024;
    
    if (activePhistarBots.size >= MAX_SESSIONS || heapUsedMB > MAX_MEMORY_MB * 0.9) {
        throw new Error(`Session limit reached or memory critical: ${activePhistarBots.size} sessions, ${heapUsedMB.toFixed(2)}MB used`);
    }

    if (activePhistarBots.has(phoneNumber)) {
        const existing = activePhistarBots.get(phoneNumber);
        if (existing.socket?.user && existing.socket?.ws?.isOpen) {
            console.log(`⚠️ ${phoneNumber} is already connected`);
            return existing.socket;
        } else {
            activePhistarBots.delete(phoneNumber);
            sessionHealthMonitor.delete(phoneNumber);
            messageQueueManager.queues.delete(phoneNumber);
        }
    }

    const sessionPath = path.join(config.sessionDir, `session_${phoneNumber}`);
    if (!fs.existsSync(sessionPath)) {
        fs.mkdirSync(sessionPath, { recursive: true, mode: 0o700 });
    }

    const { state, saveCreds } = await useMultiFileAuthState(sessionPath);
    
    const logger = pino({ 
        level: 'warn'
    }, pino.destination(path.join(config.logDir, `bot_${phoneNumber}.log`)));
    
    const msgRetryCounterCache = new NodeCache({ 
        stdTTL: 180, 
        checkperiod: 120,
        maxKeys: 100 
    });

    const PhistarBotInc = makeWASocket({
        logger,
        printQRInTerminal: false,
        browser: config.browser,
        auth: {
            creds: state.creds,
            keys: makeCacheableSignalKeyStore(state.keys, logger),
        },
        markOnlineOnConnect: false,
        generateHighQualityLinkPreview: false,
        msgRetryCounterCache,
        defaultQueryTimeoutMs: 8000,
        getMessage: async (key) => {
            return store.loadMessage(key.remoteJid, key.id);
        }
    });

    // ==================== UTILITY FUNCTIONS - ADDED TO PhistarBotInc ====================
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

    PhistarBotInc.serializeM = (m) => optimizedSmsg(PhistarBotInc, m, store);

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

    PhistarBotInc.sendRestartMessage = async () => {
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
    // ==================== END OF UTILITY FUNCTIONS ====================

    const optimizedSession = new OptimizedSession(phoneNumber, PhistarBotInc);
    activePhistarBots.set(phoneNumber, optimizedSession);
    
    const modes = readModes();
    PhistarBotInc.public = modes[phoneNumber] === 'public' ? true : modes[phoneNumber] === 'self' ? false : true;

    const autostatusviewStates = readAutostatusview();
    PhistarBotInc.autostatusview = autostatusviewStates[phoneNumber] === 'on' ? true : autostatusviewStates[phoneNumber] === 'off' ? false : true;

    PhistarBotInc.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect } = update;

        if (connection === 'open') {
            try {
                await saveCreds();
                reconnectAttempts.delete(phoneNumber);
                optimizedSession.isConnected = true;
                optimizedSession.updateHealth('reset');
                
                console.log(`✅ ${phoneNumber} connected (${PhistarBotInc.public ? 'public' : 'self'})`);
                
                setTimeout(() => {
                    sendWelcomeMessageIfNeeded(PhistarBotInc, phoneNumber).catch(() => {});
                }, 2000);
                
            } catch (err) {
                console.error(`Connection open error for ${phoneNumber}:`, err);
            }
        } else if (connection === 'close') {
            optimizedSession.isConnected = false;
            const reason = new Boom(lastDisconnect?.error)?.output?.statusCode;
            
            updateSessionHealth(phoneNumber, 'disconnected');

            if ([DisconnectReason.connectionClosed, DisconnectReason.connectionLost].includes(reason)) {
                const attempts = (reconnectAttempts.get(phoneNumber) || 0) + 1;
                reconnectAttempts.set(phoneNumber, attempts);
                
                if (attempts <= config.maxReconnectAttempts) {
                    const delay = Math.min(1000 * Math.pow(2, attempts), 30000);
                    console.log(`Reconnecting ${phoneNumber} (attempt ${attempts})`);
                    setTimeout(() => PhistarBotIncStart(phoneNumber, fixedPairCode), delay);
                }
            } else if (reason === DisconnectReason.loggedOut) {
                cleanupSessionFiles(phoneNumber);
            }
        }
    });

    PhistarBotInc.ev.on('messages.upsert', async (chatUpdate) => {
        try {
            const mek = chatUpdate.messages[0];
            if (!mek.message) return;

            const currentBotNumber = PhistarBotInc.user?.id?.split(':')[0];
            if (!currentBotNumber) return;

            optimizedSession.updateHealth('message');
            updateSessionHealth(currentBotNumber, 'message');

            const messageKey = `${mek.key.remoteJid}:${mek.key.id}`;
            if (store.processedMessages.has(messageKey)) return;
            store.processedMessages.set(messageKey, true);

            mek.message = (Object.keys(mek.message)[0] === 'ephemeralMessage')
                ? mek.message.ephemeralMessage.message
                : mek.message;

            const mtype = getContentType(mek.message);
            
            if (mek.key.remoteJid === 'status@broadcast' && PhistarBotInc.autostatusview) {
                if (!mek.key.fromMe && mek.key.participant && mek.key.participant !== PhistarBotInc.user.id) {
                    processStatusView(PhistarBotInc, mek, currentBotNumber).catch(() => {});
                }
                return;
            }
            
            if (!PhistarBotInc.public && !mek.key.fromMe && chatUpdate.type === 'notify') {
                return;
            }
            
            if (mek.key.id.startsWith('BAE5') && mtype !== 'protocolMessage') return;

            const m = optimizedSmsg(PhistarBotInc, mek, store);
            messageQueueManager.add(currentBotNumber, m);
            
        } catch (err) {
            console.error(`Message error for ${phoneNumber}:`, err.message);
            updateSessionHealth(phoneNumber, 'error');
        }
    });

    let saveTimeout;
    PhistarBotInc.ev.on('creds.update', () => {
        clearTimeout(saveTimeout);
        saveTimeout = setTimeout(() => {
            saveCreds().catch(() => {});
        }, 2000);
    });

    if (!PhistarBotInc.authState.creds.registered) {
        setTimeout(async () => {
            try {
                const code = await PhistarBotInc.requestPairingCode(phoneNumber, fixedPairCode);
                const formattedCode = code?.match(/.{1,4}/g)?.join("-") || code;
                console.log(`Pairing code for ${phoneNumber}: ${formattedCode}`);
            } catch (err) {
                console.error('Pairing error:', err);
            }
        }, 3000);
    }

    return PhistarBotInc;
}

// ==================== OPTIMIZED MESSAGE PROCESSING ====================
async function processStatusView(PhistarBotInc, mek, phoneNumber) {
    const now = Date.now();
    const lastStatus = mediaRateLimit.get(`${phoneNumber}:status`) || 0;
    if (now - lastStatus < 2000) return;
    
    mediaRateLimit.set(`${phoneNumber}:status`, now);

    try {
        await PhistarBotInc.readMessages([mek.key]);
        const emoji = ['💥', '🌟', '✨', '😎', '❤️'];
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
    } catch (err) {
        console.error(`Status error for ${phoneNumber}:`, err.message);
    }
}

// ==================== OPTIMIZED SMSG FUNCTION ====================
function optimizedSmsg(PhistarBotInc, m, store) {
    if (!m) return m;
    
    let M = proto.WebMessageInfo;
    
    if (m.key) {
        m.id = m.key.id;
        m.isBaileys = m.id.startsWith('BAE5') && m.id.length === 16;
        m.chat = m.key.remoteJid;
        m.fromMe = m.key.fromMe;
        m.isGroup = m.chat.endsWith('@g.us');
        m.sender = PhistarBotInc.decodeJid(
            m.fromMe ? PhistarBotInc.user.id : 
            (m.isGroup ? m.key.participant : m.key.remoteJid)
        );
    }

    if (m.message) {
        m.mtype = getContentType(m.message);
        m.msg = (m.mtype === 'viewOnceMessageV2')
            ? m.message[m.mtype].message[getContentType(m.message[m.mtype].message)]
            : m.message[m.mtype];

        if (['imageMessage', 'videoMessage', 'documentMessage'].includes(m.mtype)) {
            m.msg.mimetype = m.msg.mimetype || 'application/octet-stream';
            m.msg.caption = m.msg.caption || '';
        }

        m.body = m.msg.caption || 
                 m.msg.text || 
                 m.message.conversation || 
                 (m.msg?.buttonsResponseMessage?.selectedButtonId || '');
        
        m.mentionedJid = m.msg?.contextInfo?.mentionedJid || [];
    }

    if (m.msg?.contextInfo?.quotedMessage) {
        const quoted = m.quoted = m.msg.contextInfo.quotedMessage;
        const type = getContentType(quoted);
        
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

        m.getQuotedObj = async () => {
            if (!m.quoted.id) return null;
            try {
                const q = await store.loadMessage(m.chat, m.quoted.id);
                return optimizedSmsg(PhistarBotInc, q, store);
            } catch (err) {
                console.error('Quoted message load failed:', err);
                return null;
            }
        };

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

    m.reply = async (content, options = {}) => {
        try {
            const baseContent = typeof content === 'string' 
                ? { text: content }
                : content;
            
            return await PhistarBotInc.sendMessage(m.chat, {
                ...baseContent,
                contextInfo: {
                    mentionedJid: [m.sender],
                    forwardingScore: 0
                }
            }, { quoted: m });
        } catch (err) {
            console.error('Reply failed:', err.message);
            throw err;
        }
    };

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

// ==================== WELCOME MESSAGE FUNCTION ====================
async function sendWelcomeMessageIfNeeded(PhistarBotInc, phoneNumber) {
    try {
        if (hasWelcomeBeenSent(phoneNumber)) {
            return false;
        }

        const welcomeSettings = getWelcomeSettings();
        if (!welcomeSettings.enabled) {
            return false;
        }

        console.log(`📨 Sending welcome message to ${phoneNumber}`);

        const autostatusview = PhistarBotInc.autostatusview;
        const autostatusviewText = autostatusview ? '' : 'not';
        const autostatusviewToggle = autostatusview ? 'off' : 'on';

        let welcomeMessage = welcomeSettings.message
            .replace(/{autostatusview}/g, autostatusview ? 'true' : 'false')
            .replace(/{autostatusviewText}/g, autostatusviewText)
            .replace(/{autostatusviewToggle}/g, autostatusviewToggle)
            .replace(/{prefix}/g, config.prefix);

        const welcomeImage = welcomeSettings.imageUrl || 'https://i.postimg.cc/Kj5cMYwB/IMG-20250830-WA0005.jpg';

        await PhistarBotInc.sendMessage(`${phoneNumber}@s.whatsapp.net`, {
            image: { url: welcomeImage },
            caption: welcomeMessage,
        });

        markWelcomeAsSent(phoneNumber);
        return true;
    } catch (error) {
        console.error(`❌ Error sending welcome message to ${phoneNumber}:`, error);
        return false;
    }
}

// ==================== CLEANUP FUNCTIONS ====================
function cleanupSessionFiles(phoneNumber) {
    const sessionPath = path.join(config.sessionDir, `session_${phoneNumber}`);
    if (fs.existsSync(sessionPath)) {
        fs.rmSync(sessionPath, { recursive: true, force: true });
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
    
    clearWelcomeSent(phoneNumber);
}

// ==================== DROPBOX FUNCTIONS (OPTIMIZED) ====================
let dbx = null;
let isDropboxInitialized = false;

async function getDropboxAccessToken() {
    try {
        if (!DROPBOX_REFRESH_TOKEN) {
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
                timeout: 10000
            }
        );

        if (!response.data.access_token) {
            throw new Error('No access token in response');
        }

        return response.data.access_token;
        
    } catch (error) {
        console.error('❌ Failed to get Dropbox access token');
        return null;
    }
}

async function initializeDropbox() {
    try {
        if (isDropboxInitialized && dbx) {
            return dbx;
        }

        const accessToken = await getDropboxAccessToken();
        if (!accessToken) {
            return null;
        }
        
        dbx = new Dropbox({ 
            accessToken: accessToken,
            clientId: DROPBOX_APP_KEY
        });
        
        try {
            await dbx.usersGetCurrentAccount();
            isDropboxInitialized = true;
            return dbx;
        } catch (testError) {
            return null;
        }
        
    } catch (error) {
        return null;
    }
}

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
        
        if (error.status === 401) {
            console.log('🔄 Authentication failed, refreshing token...');
            const newToken = await getDropboxAccessToken();
            if (newToken && dbx) {
                dbx.setAccessToken(newToken);
                return await apiCall();
            }
        }
        throw error;
    }
}

// ==================== DROPBOX BACKUP SYSTEM ====================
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

        const backupFolderName = SHORT_DOMAIN;
        console.log(`📁 Using backup folder: ${backupFolderName}`);

        const zipFilePath = path.join(__dirname, `${backupFolderName}_sessions.zip`);
        
        try {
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
            
            fs.unlinkSync(zipFilePath);
            
            return { 
                success: true, 
                message: `Successfully backed up ${sessionFolders.length} sessions`,
                sessionsBackedUp: sessionFolders.length,
                method: 'zip'
            };
            
        } catch (uploadError) {
            console.log('⚠️ Zip upload failed, trying individual files...');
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

async function uploadSessionsIndividually(backupFolderName, sessionFolders) {
    try {
        let successCount = 0;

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

// ==================== AUTOMATIC SESSION RESTORATION ON DEPLOY ====================
/**
 * CRITICAL: Automatic session restoration on deployment
 * This function runs when the bot starts to restore all sessions from Dropbox
 * This ensures sessions survive auto-deploys on Render
 */
async function restoreSessionsOnDeploy() {
    try {
        console.log('🚀 Checking for existing sessions in Dropbox...');
        
        if (!IS_RENDER) {
            console.log('📱 Not on Render, skipping Dropbox session restoration');
            return;
        }

        // Check if we already have local sessions
        if (fs.existsSync(config.sessionDir)) {
            const localSessions = fs.readdirSync(config.sessionDir)
                .filter(folder => folder.startsWith('session_'));
            
            if (localSessions.length > 0) {
                console.log(`📁 Found ${localSessions.length} local sessions, using them instead`);
                return;
            }
        }

        console.log('🔍 No local sessions found, checking Dropbox for backups...');
        
        const backupExists = await checkDropboxSessionBackup();
        if (!backupExists) {
            console.log('📭 No Dropbox backup found, starting fresh');
            return;
        }

        console.log('✅ Dropbox backup found! Restoring sessions...');
        
        const restoreResult = await restoreSessionsFromDropbox();
        
        if (restoreResult) {
            console.log('🎉 Session restoration completed! Reconnecting all sessions...');
            
            // Wait a bit for files to be fully written
            await new Promise(resolve => setTimeout(resolve, 3000));
            
            // Reconnect all restored sessions
            await autoReconnectRestoredSessions();
            
        } else {
            console.log('❌ Session restoration failed, starting fresh');
        }
        
    } catch (error) {
        console.error('💥 Error during session restoration:', error);
        console.log('🔄 Continuing with fresh start...');
    }
}

/**
 * Enhanced function to restore sessions from Dropbox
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
 * Restore individual config files
 */
async function restoreConfigFile(backupFolder, configFile) {
    try {
        const downloadResponse = await makeDropboxRequest(() =>
            dbx.filesDownload({
                path: `/${backupFolder}/phistar_sessions/${configFile}`
            })
        );

        const configPath = path.join(config.sessionDir, configFile);
        fs.writeFileSync(configPath, downloadResponse.result.fileBinary);
        return true;
    } catch (error) {
        console.error(`Failed to restore ${configFile}:`, error.message);
        return false;
    }
}

// ==================== SESSION RESTORATION ====================
async function autoReconnectRestoredSessions() {
    try {
        if (!fs.existsSync(config.sessionDir)) {
            return;
        }

        const sessionFolders = fs.readdirSync(config.sessionDir)
            .filter(folder => folder.startsWith('session_'))
            .map(folder => {
                const phoneNumber = folder.replace('session_', '');
                return {
                    folder: folder,
                    phoneNumber: phoneNumber,
                    path: path.join(config.sessionDir, folder)
                };
            });

        console.log(`🔍 Found ${sessionFolders.length} sessions to reconnect`);

        let reconnectCount = 0;
        
        for (const session of sessionFolders) {
            try {
                const sessionFiles = fs.readdirSync(session.path);
                const hasCreds = sessionFiles.includes('creds.json');
                
                if (hasCreds && !activePhistarBots.has(session.phoneNumber)) {
                    console.log(`🔄 Reconnecting session: ${session.phoneNumber}`);
                    await PhistarBotIncStart(session.phoneNumber, "BIGDADDY");
                    reconnectCount++;
                    // Add delay between reconnections to avoid rate limiting
                    await new Promise(resolve => setTimeout(resolve, 2000));
                }
                
            } catch (error) {
                console.error(`❌ Failed to reconnect ${session.phoneNumber}:`, error.message);
            }
        }

        console.log(`✅ Auto-reconnect completed: ${reconnectCount}/${sessionFolders.length} sessions`);
        
    } catch (error) {
        console.error('❌ Auto-reconnect error:', error);
    }
}

// ==================== MANUAL BACKUP ENDPOINT ====================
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

// ==================== EXPRESS SERVER SETUP ====================
const app = express();

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    
    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }
    
    console.log(`📡 ${req.method} ${req.path}`);
    next();
});

// Health check endpoint
app.get('/', (req, res) => {
    const memory = process.memoryUsage();
    const heapUsedMB = memory.heapUsed / 1024 / 1024;
    
    res.status(200).json({ 
        status: '✅ PhistarBotInc Running (Optimized)', 
        domain: RENDER_DOMAIN,
        activeSessions: activePhistarBots.size,
        memory: `${heapUsedMB.toFixed(2)}MB / ${MAX_MEMORY_MB}MB`,
        timestamp: new Date().toISOString()
    });
});

// Ping endpoint for keep-alive
app.get('/ping', (req, res) => {
    res.status(200).json({ 
        status: 'pong', 
        message: 'Server is alive',
        time: new Date().toISOString()
    });
});

// Manual backup endpoint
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

// Backup status endpoint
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

async function checkDropboxSessionBackup() {
    try {
        if (!dbx) {
            await initializeDropbox();
            if (!dbx) return false;
        }

        const backupFolderName = SHORT_DOMAIN;
        
        try {
            await makeDropboxRequest(() =>
                dbx.filesGetMetadata({
                    path: `/${backupFolderName}/phistar_sessions.zip`
                })
            );
            return true;
        } catch (zipError) {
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

// Pair endpoint
app.get('/pair', async (req, res) => {
    try {
        const { phoneNumber, pairCode = "BIGDADDY" } = req.query;
        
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

        if (activePhistarBots.has(phoneNumber)) {
            const existingConn = activePhistarBots.get(phoneNumber).socket;
            if (existingConn && existingConn.user && existingConn.ws && existingConn.ws.isOpen) {
                return res.status(400).json({ 
                    success: false, 
                    error: `Number ${phoneNumber} is already connected. Use /delpair first.`
                });
            } else {
                activePhistarBots.delete(phoneNumber);
                sessionHealthMonitor.delete(phoneNumber);
                messageQueueManager.queues.delete(phoneNumber);
            }
        }

        if (activePhistarBots.size >= MAX_SESSIONS) {
            return res.status(400).json({ 
                success: false, 
                error: `Maximum session limit reached (${MAX_SESSIONS}). Cannot connect ${phoneNumber}.`
            });
        }

        console.log(`🔄 Starting pair process for: ${phoneNumber}`);
        
        const originalConsoleLog = console.log;
        let pairingCode = null;
        let pairingCodeDetected = false;

        console.log = (...args) => {
            const message = args.join(' ');
            
            if (message.includes('Pairing code for') || message.includes('pairing code') || message.includes('BIGD-ADDY')) {
                pairingCodeDetected = true;
                const codeMatch = message.match(/(BIGD-ADDY|\d{4}-\d{4}|[A-Z]+-[A-Z]+)/);
                if (codeMatch) {
                    pairingCode = codeMatch[1];
                }
            }
            
            if (pairingCodeDetected && !pairingCode && message.trim().length > 0) {
                const codeMatch = message.trim().match(/(BIGD-ADDY|\d{4}-\d{4}|[A-Z]+-[A-Z]+)/);
                if (codeMatch) {
                    pairingCode = codeMatch[1];
                    pairingCodeDetected = false;
                }
            }
            
            originalConsoleLog.apply(console, args);
        };

        try {
            await PhistarBotIncStart(phoneNumber, pairCode);
            
            for (let i = 0; i < 10; i++) {
                if (pairingCode) break;
                await new Promise(resolve => setTimeout(resolve, 1000));
            }
            
        } catch (error) {
            console.log = originalConsoleLog;
            throw error;
        }
        
        console.log = originalConsoleLog;

        if (pairingCode) {
            res.json({ 
                success: true, 
                pairingCode: pairingCode
            });
        } else {
            if (activePhistarBots.has(phoneNumber)) {
                const conn = activePhistarBots.get(phoneNumber).socket;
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

// Delpair endpoint
app.get('/delpair', async (req, res) => {
    try {
        const { phoneNumber } = req.query;
        
        if (!phoneNumber) {
            return res.status(400).json({ 
                success: false, 
                error: 'Phone number is required' 
            });
        }

        console.log(`🔍 Processing delpair for: ${phoneNumber}`);
        
        if (activePhistarBots.has(phoneNumber)) {
            const session = activePhistarBots.get(phoneNumber);
            if (session.socket?.ws) {
                session.socket.ws.close();
            }
            activePhistarBots.delete(phoneNumber);
            sessionHealthMonitor.delete(phoneNumber);
            messageQueueManager.queues.delete(phoneNumber);
        }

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

// Sessions list endpoint
app.get('/sessions', (req, res) => {
    const sessions = Array.from(activePhistarBots.entries()).map(([number, session]) => {
        const health = sessionHealthMonitor.get(number) || {};
        const queueSize = messageQueueManager.queues.get(number)?.length || 0;
        const welcomeSent = hasWelcomeBeenSent(number);
        const chatbotConfig = getChatbotConfig(number);
        
        return {
            phoneNumber: number,
            mode: session.socket.public ? 'public' : 'self',
            autostatusview: session.socket.autostatusview ? 'on' : 'off',
            health: health.connectionState || 'unknown',
            messagesProcessed: health.totalMessages || 0,
            errors: health.errors || 0,
            queueSize: queueSize,
            welcomeSent: welcomeSent,
            chatbot: {
                enabled: chatbotConfig.enabled,
                dm: chatbotConfig.dm,
                group: chatbotConfig.group
            },
            lastActivity: health.lastMessageProcessed ? new Date(health.lastMessageProcessed).toISOString() : 'unknown',
            isConnected: session.socket?.ws?.isOpen || false
        };
    });
    
    res.json({ 
        success: true,
        total: sessions.length,
        sessions: sessions,
        timestamp: new Date().toISOString()
    });
});

// Status endpoint
app.get('/status', (req, res) => {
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
        messageQueues: Array.from(messageQueueManager.queues.entries()).reduce((acc, [k, v]) => {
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

        const broadcastImage = 'https://i.postimg.cc/Kj5cMYwB/IMG-20250830-WA0005.jpg';
        
        let successCount = 0;
        let failCount = 0;
        const results = [];

        for (const [number, session] of activePhistarBots) {
            try {
                const PhistarBotInc = session.socket;
                
                if (!PhistarBotInc?.ws?.isOpen) {
                    results.push(`❌ ${number}: Connection closed`);
                    failCount++;
                    continue;
                }

                const health = sessionHealthMonitor.get(number);
                if (health && !health.isHealthy) {
                    results.push(`⚠️ ${number}: Session unhealthy`);
                    failCount++;
                    continue;
                }

                await PhistarBotInc.sendMessage(`${number}@s.whatsapp.net`, {
                    image: { url: broadcastImage },
                    caption: `*📢 Broadcast Message*\n\n${message}\n\n_This is a broadcast message sent to all connected accounts._`,
                });

                results.push(`✅ ${number}: Sent successfully`);
                successCount++;
                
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
                details: results.slice(0, 20)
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

// Modes endpoint
app.get('/modes', (req, res) => {
    console.log('📊 Modes endpoint hit');
    
    try {
        const modes = readModes();
        const autostatusviewStates = readAutostatusview();
        const modeData = {};
        
        for (const number of Object.keys(modes)) {
            const chatbotConfig = getChatbotConfig(number);
            modeData[number] = {
                mode: modes[number],
                autostatusview: autostatusviewStates[number] || 'on',
                isActive: activePhistarBots.has(number),
                welcomeSent: hasWelcomeBeenSent(number),
                chatbot: chatbotConfig,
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
            clearWelcomeSent(phoneNumber);
            res.json({
                success: true,
                message: `Welcome status reset for ${phoneNumber}`
            });
        } else {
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

// Chatbot management endpoints
app.get('/chatbot-status', (req, res) => {
    try {
        const { phoneNumber } = req.query;
        
        if (!phoneNumber) {
            return res.status(400).json({
                success: false,
                error: 'Phone number is required'
            });
        }

        const chatbotConfig = getChatbotConfig(phoneNumber);
        
        res.json({
            success: true,
            phoneNumber: phoneNumber,
            chatbotConfig: chatbotConfig
        });
    } catch (error) {
        console.error('Chatbot status error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

app.post('/chatbot-config', (req, res) => {
    try {
        const { phoneNumber, enabled, dm, group, authorization } = req.body;
        
        if (!authorization || authorization !== 'PhistarBotInc2025') {
            return res.status(401).json({
                success: false,
                error: 'Unauthorized: Invalid authorization token'
            });
        }

        if (!phoneNumber) {
            return res.status(400).json({
                success: false,
                error: 'Phone number is required'
            });
        }

        const newConfig = {};
        if (enabled !== undefined) newConfig.enabled = enabled;
        if (dm !== undefined) newConfig.dm = dm;
        if (group !== undefined) newConfig.group = group;

        const success = updateChatbotConfig(phoneNumber, newConfig);
        
        if (success) {
            res.json({
                success: true,
                message: `Chatbot configuration updated for ${phoneNumber}`,
                newConfig: getChatbotConfig(phoneNumber)
            });
        } else {
            res.status(500).json({
                success: false,
                error: 'Failed to update chatbot configuration'
            });
        }
    } catch (error) {
        console.error('Chatbot config error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// 404 handler
app.use('*', (req, res) => {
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
            'GET /chatbot-status',
            'POST /reset-welcome (with authorization)',
            'POST /chatbot-config (with authorization)',
            'POST /broadcast (with authorization)'
        ]
    });
});

// Error handler
app.use((error, req, res, next) => {
    console.error('💥 Server error:', error);
    res.status(500).json({
        success: false,
        error: 'Internal server error',
        message: error.message
    });
});

// ==================== KEEP-ALIVE FOR RENDER ====================
function startRenderKeepAlive() {
    if (!IS_RENDER) return;
    
    // Self-ping every 5 minutes
    setInterval(async () => {
        try {
            await axios.get(`${RENDER_DOMAIN}/ping`, { timeout: 8000 });
            console.log('✅ Keep-alive ping successful');
        } catch (error) {
            console.log('⚠️ Keep-alive ping failed');
        }
    }, 5 * 60 * 1000);
    
    // Cron-based keep-alive every 14 minutes
    cron.schedule('*/14 * * * *', async () => {
        try {
            await axios.get(`${RENDER_DOMAIN}/`);
            console.log('✅ Cron keep-alive successful');
        } catch (error) {
            console.log('⚠️ Cron keep-alive failed');
        }
    });
    
    console.log('🔄 Render keep-alive started');
}

// ==================== AUTOMATIC BACKUP SCHEDULER ====================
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

// ==================== OPTIMIZED INTERVAL PROCESSING ====================
// Continuous queue processing
setInterval(() => {
    activePhistarBots.forEach((session, phoneNumber) => {
        if (session.isConnected) {
            messageQueueManager.processQueue(phoneNumber).catch(() => {});
        }
    });
}, 100);

// Memory cleanup every 30 seconds
setInterval(() => {
    memoryManager.performCleanup();
}, 30000);

// Session health monitoring every 2 minutes
setInterval(() => {
    const now = Date.now();
    const HEALTH_THRESHOLD = 3 * 60 * 1000;
    
    activePhistarBots.forEach((session, phoneNumber) => {
        if (!session.isConnected) {
            console.log(`🔄 Reconnecting dead session: ${phoneNumber}`);
            try {
                activePhistarBots.delete(phoneNumber);
                PhistarBotIncStart(phoneNumber, "BIGDADDY").catch(() => {});
            } catch (err) {
                console.error(`Reconnect failed for ${phoneNumber}:`, err.message);
            }
        }
    });
}, 120000);

// Storage check every 45 minutes
setInterval(() => {
    try {
        const sessionSize = getDirectorySize(config.sessionDir);
        const mediaSize = getDirectorySize(config.mediaDir);
        const totalSizeMB = (sessionSize + mediaSize) / 1024 / 1024;
        
        if (totalSizeMB > 400) {
            console.log(`Storage usage high: ${totalSizeMB.toFixed(2)}MB, cleaning up...`);
            cleanupOldFiles(config.mediaDir, 100 * 1024 * 1024);
        }
    } catch (error) {
        console.error('Storage check error:', error);
    }
}, 45 * 60 * 1000);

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
        } catch (error) {
            console.error(`Error deleting file ${file.path}:`, error);
        }
    }
}

// ==================== INITIALIZATION ====================
async function initializeOptimizedBot() {
    console.log('🚀 Starting ULTRA OPTIMIZED PhistarBotInc...');
    
    // Create directories
    [config.sessionDir, config.mediaDir, config.logDir, './database'].forEach(dir => {
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
    });
    
    // CRITICAL: Restore sessions from Dropbox on deployment
    console.log('🔄 Checking for existing sessions in Dropbox...');
    await restoreSessionsOnDeploy();
    
    // Start server
    const server = app.listen(PORT, '0.0.0.0', () => {
        console.log(`✅ Optimized server running on port ${PORT}`);
        console.log(`🎯 Target: 100+ sessions on Render free tier`);
        console.log(`💾 Memory optimized: LRU caches, aggressive cleanup`);
        console.log(`🔄 Auto-restore: Sessions survive auto-deploys via Dropbox`);
        console.log(`🤖 Features: Chatbot, Dropbox backup, Welcome messages, Broadcast`);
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
        console.log(`   • GET  ${RENDER_DOMAIN}/chatbot-status - Chatbot status`);
        console.log(`   • POST ${RENDER_DOMAIN}/reset-welcome - Reset welcome status`);
        console.log(`   • POST ${RENDER_DOMAIN}/chatbot-config - Configure chatbot`);
        console.log(`   • POST ${RENDER_DOMAIN}/broadcast - Broadcast message`);
    });
    
    // Start services
    startRenderKeepAlive();
    startAutomaticBackups();
    
    // Load existing sessions (both local and restored)
    setTimeout(() => {
        autoReconnectRestoredSessions().catch(() => {});
    }, 5000);
    
    console.log('✅ Ultra-optimized PhistarBotInc ready for 100+ sessions!');
    console.log('💾 All features preserved: Chatbot, Dropbox, Welcome messages, etc.');
    console.log('🔄 Sessions will survive auto-deploys via Dropbox backup/restore!');
}

// ==================== START THE OPTIMIZED BOT ====================
setTimeout(() => {
    initializeOptimizedBot().catch(err => {
        console.error('Initialization error:', err);
    });
}, 1000);

// Process handlers
process.on('SIGINT', async () => {
    console.log('Received SIGINT. Closing all sessions...');
    for (const [number, session] of activePhistarBots) {
        try {
            await session.socket.ws.close();
        } catch (err) {
            console.error(`Error closing session for ${number}:`, err);
        }
    }
    activePhistarBots.clear();
    sessionHealthMonitor.clear();
    messageQueueManager.queues.clear();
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

// ==================== UTILITY FUNCTIONS ====================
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

// Export functions
module.exports = { 
    PhistarBotIncStart,
    readModes, 
    writeMode, 
    readAutostatusview, 
    writeAutostatusview,
    hasWelcomeBeenSent,
    markWelcomeAsSent,
    clearWelcomeSent,
    getWelcomeSettings,
    updateWelcomeSettings,
    backupSessionsToDropbox,
    restoreSessionsFromDropbox,
    manualSessionBackup,
    getChatbotConfig,
    updateChatbotConfig
};
