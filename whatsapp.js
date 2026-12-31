const fs = require('fs');
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');

// পিসিতে থাকা Chrome বা Edge অটোমেটিক খুঁজে নেওয়া
const browsers = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];
const browserPath = browsers.find((p) => fs.existsSync(p));

let ready = false;

const client = new Client({
  authStrategy: new LocalAuth(),
  puppeteer: {
    executablePath: browserPath,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  }
});

client.on('qr', (qr) => {
  console.log('\n📱 আপনার ফোনের WhatsApp (Linked Devices) দিয়ে নিচের QR কোডটি স্ক্যান করুন:');
  qrcode.generate(qr, { small: true });
});

client.on('ready', () => {
  ready = true;
  console.log('✅ WhatsApp সফলভাবে কানেক্ট হয়েছে!');
});

client.initialize();

async function sendWhatsApp(phone, message) {
  if (!ready) return console.log('⚠️ WhatsApp এখনো কানেক্ট হয়নি!');
  try {
    let number = phone.replace(/\D/g, '');
    if (number.startsWith('01')) number = '88' + number;
    await client.sendMessage(`${number}@c.us`, message);
    console.log(`📩 WhatsApp মেসেজ চলে গেছে: ${phone}`);
  } catch (err) {
    console.log('❌ মেসেজ পাঠাতে সমস্যা:', err.message);
  }
}

module.exports = { sendWhatsApp };