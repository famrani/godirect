import {MessagingKeys,startMessagingKeys} from './gd-p3.js';
import {storageNamespace} from './storage-namespace.js';
import { browserFirebaseConfig } from './deployment-config.js';
import fs from 'fs';
import path from 'path';
import admin from 'firebase-admin';
import { UtilsService } from './utils.service.js';

export class FirebaseService {
  public gdP3?:MessagingKeys;
  private initialized = false;
  public db!: admin.database.Database;
  public auth!: admin.auth.Auth;

  constructor(private readonly utils = new UtilsService()) {}

  async initFirebase(): Promise<void> {
    if (this.initialized) return;
    storageNamespace();
    const databaseURL = this.utils.requiredEnv('FIREBASE_DATABASE_URL');
    const configuredPath = this.utils.requiredEnv('FIREBASE_SERVICE_ACCOUNT');
    const serviceAccountPath = path.resolve(process.cwd(), configuredPath);
    if (!fs.existsSync(serviceAccountPath)) throw new Error(`Firebase service account not found: ${serviceAccountPath}`);
    const serviceAccount = JSON.parse(fs.readFileSync(serviceAccountPath, 'utf8')) as admin.ServiceAccount;

    const browser = browserFirebaseConfig();
    if (browser && browser.config.projectId !== (serviceAccount as admin.ServiceAccount & {project_id?: string}).project_id) {
      throw new Error('Firebase browser project does not match the service account');
    }

    if (!admin.apps.length) {
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        databaseURL,
        storageBucket: process.env.FIREBASE_STORAGE_BUCKET || undefined
      });
    }
    this.db = admin.database();
    this.auth = admin.auth();

    // Force a real RTDB operation before the web server starts.
    await this.db.ref('.info/connected').once('value');
    const indexMode=process.env.GD_MESSAGING_INDEX;
    if(indexMode==='true'||indexMode==='check'){
      try{
        const name='gd-messaging-discovery';
        const discovery=admin.apps.find(app=>app?.name===name)||admin.initializeApp(admin.app().options,name);
        const db=discovery.database();
        startMessagingKeys(this,db,indexMode==='check');
        // A listener on .info alone may not open the second RTDB connection.
        void db.ref('messageThreads').limitToFirst(1).once('value')
          .catch(()=>console.warn('[GoDirect P3] discovery connection unavailable'));
      }catch{console.warn('[GoDirect P3] setup failed, using P2');}
    }
    this.initialized = true;
    console.log(`[Firebase] Admin initialized for ${databaseURL}`);
  }
}
