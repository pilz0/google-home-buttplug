require('dotenv').config();
const https = require('https');
const fs = require('fs');
const path = require('path');

const EMAIL = process.env.SINRIC_EMAIL;
const PASSWORD = process.env.SINRIC_PASSWORD;
if (!EMAIL || !PASSWORD) {
  console.error('[Setup Error] Missing credentials. Please provide SINRIC_EMAIL and SINRIC_PASSWORD as environment variables.');
  console.error('Example: SINRIC_EMAIL=f@pilz.foo SINRIC_PASSWORD=xxx npm run setup');
  process.exit(1);
}

const DEVICE_NAME = process.env.DEVICE_NAME || 'buttplug';
const PRODUCT_ID_DIMMABLE = '5c8691857860b80e4cc7041f'; // Sinric Pro "Switch with Dimming"

function apiRequest(pathname, token = null, method = 'GET', data = null) {
  return new Promise((resolve, reject) => {
    const headers = {};
    if (token) headers['Authorization'] = 'Bearer ' + token;
    if (data) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(data);
    }
    const req = https.request({
      hostname: 'portal.sinric.pro',
      path: pathname,
      method,
      headers
    }, res => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        if (res.statusCode && res.statusCode >= 400) {
          return reject(new Error(`HTTP ${res.statusCode} from ${pathname}: ${body}`));
        }
        try {
          const parsed = JSON.parse(body);
          resolve(parsed);
        } catch (e) {
          reject(new Error(`Failed to parse response from ${pathname}: ${body}`));
        }
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function login(email, password) {
  const postData = JSON.stringify({ client_id: 'portal' });
  const auth = Buffer.from(`${email}:${password}`).toString('base64');
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'portal.sinric.pro',
      path: '/api/v1/auth',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Basic ' + auth,
        'Content-Length': Buffer.byteLength(postData)
      }
    }, res => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        if (res.statusCode && res.statusCode >= 400) {
          return reject(new Error(`HTTP ${res.statusCode} from /api/v1/auth: ${body}`));
        }
        try {
          const parsed = JSON.parse(body);
          if (parsed.success && parsed.accessToken) {
            resolve(parsed.accessToken);
          } else {
            reject(new Error(`Sinric Pro authentication failed: ${parsed.message || body}`));
          }
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

async function runSetup() {
  console.log(`[Setup] Authenticating with Sinric Pro as ${EMAIL}...`);
  const token = await login(EMAIL, PASSWORD);
  console.log('[Setup] Authenticated successfully!');

  // 1. Get all credentials (we'll select the right one after finding the device)
  console.log('[Setup] Fetching API credentials...');
  const credsRes = await apiRequest('/api/v1/credentials/appkeyandsecret', token);
  if (!credsRes.success || !credsRes.credentials || credsRes.credentials.length === 0) {
    throw new Error('No App Key / Secret found on Sinric Pro account.');
  }
  const allCreds = credsRes.credentials;
  console.log(`[Setup] Found ${allCreds.length} credential set(s).`);

  // 2. Check existing devices
  console.log('[Setup] Checking existing devices...');
  const devicesRes = await apiRequest('/api/v1/devices', token);
  if (!devicesRes.success) {
    throw new Error(`Failed to fetch devices: ${devicesRes.message || JSON.stringify(devicesRes)}`);
  }
  let deviceId = null;
  if (Array.isArray(devicesRes.devices)) {
    const existing = devicesRes.devices.find(d => d.name.toLowerCase() === DEVICE_NAME.toLowerCase());
    if (existing) {
      deviceId = existing.id;
      console.log(`[Setup] Found existing device "${existing.name}" (ID: ${deviceId})`);
    }
  }

  // 3. Create device if not found
  if (!deviceId) {
    console.log(`[Setup] Creating new dimmable switch "${DEVICE_NAME}" on Sinric Pro...`);
    const newDevicePayload = JSON.stringify({
      name: DEVICE_NAME,
      description: 'Buttplug Virtual Switch with Dimming',
      productId: PRODUCT_ID_DIMMABLE
    });
    const createRes = await apiRequest('/api/v1/devices', token, 'POST', newDevicePayload);
    if (createRes.success && createRes.device && createRes.device.id) {
      deviceId = createRes.device.id;
      console.log(`[Setup] Device created successfully! ID: ${deviceId}`);
    } else {
      throw new Error(`Failed to create device: ${JSON.stringify(createRes)}`);
    }
  }

  // 4. Determine which credential set the device is bound to
  console.log('[Setup] Resolving device-bound credentials...');
  let appKey = allCreds[0].appkey;
  let appSecret = allCreds[0].appsecert || allCreds[0].appsecret;

  try {
    const deviceDetail = await apiRequest(`/api/v1/devices/${deviceId}`, token);
    const device = deviceDetail.device || deviceDetail;
    if (device.accessKey && device.accessKey.appkey) {
      const boundAppKey = device.accessKey.appkey;
      const boundCred = allCreds.find(c => c.appkey === boundAppKey);
      if (boundCred) {
        appKey = boundCred.appkey;
        appSecret = boundCred.appsecert || boundCred.appsecret;
        console.log(`[Setup] Device is bound to credential set "${boundCred.appname}".`);
      } else {
        console.log(`[Setup] Warning: Device bound to unknown appkey ${boundAppKey}, using default.`);
      }
    }
  } catch (err) {
    console.log(`[Setup] Could not fetch device details, using first credential set.`);
  }
  console.log(`[Setup] App Key: ${appKey}`);

  // 5. Write .env file
  const envContent = [
    `# Generated by npm run setup on ${new Date().toISOString()}`,
    `SINRIC_APP_KEY=${appKey}`,
    `SINRIC_APP_SECRET=${appSecret}`,
    `SINRIC_DEVICE_ID=${deviceId}`,
    `INTIFACE_WS_URL=ws://127.0.0.1:12345`,
    ''
  ].join('\n');

  const envPath = path.resolve(__dirname, '../.env');
  fs.writeFileSync(envPath, envContent, 'utf8');
  console.log(`[Setup] Successfully wrote configuration to ${envPath}`);
  console.log('\n======================================================');
  console.log('Setup Complete!');
  console.log('Next step: Link Sinric Pro in your Google Home app:');
  console.log('1. Open Google Home app on your phone.');
  console.log('2. Tap Devices -> Add (+) -> Works with Google.');
  console.log(`3. Search for "Sinric Pro", sign in with ${EMAIL}.`);
  console.log(`4. Your virtual device "${DEVICE_NAME}" will appear.`);
  console.log('======================================================\n');
}

runSetup().catch(err => {
  console.error('[Setup Error]', err);
  process.exit(1);
});
