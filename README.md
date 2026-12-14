# MoneyBrain
เว็บไซต์รวมการคำนวณตัวเลขทางการเงิน เพื่อวางแผนการเงินในอนาคต

## ตั้งค่า Google login และซิงก์ข้อมูล

หน้าเว็บทำงานแบบ static บน GitHub Pages; การซิงก์ข้ามอุปกรณ์ใช้ Firebase Authentication และ Cloud Firestore โดยยังเก็บข้อมูลในเครื่องเมื่อยังไม่ได้เข้าสู่ระบบ

1. สร้าง Firebase project แล้วเพิ่ม Web app จาก Firebase Console
2. คัดลอกค่า `apiKey`, `authDomain`, `projectId` และ `appId` มาแทนค่า `YOUR_FIREBASE_...` ใน `firebase-config.js`
   - ค่า Web app config เป็นค่าที่เปิดเผยต่อ browser ได้ ห้ามใส่ service-account key หรือ private key ในไฟล์นี้
3. ใน **Authentication → Sign-in method** เปิด Google provider
4. ใน **Authentication → Settings → Authorized domains** เพิ่ม `anne1133.github.io` (และ `localhost` หากทดสอบบนเครื่อง)
5. สร้าง Cloud Firestore database แล้วนำกฎใน `firestore.rules` ไปวางและ Publish ในหน้า **Firestore → Rules**
6. เปิดเว็บผ่าน GitHub Pages หรือ local HTTP server แล้วกด **เข้าสู่ระบบด้วย Google** การเปิดไฟล์ด้วย `file://` ไม่รองรับ Google sign-in

เมื่อเข้าสู่ระบบครั้งแรก ข้อมูลใน browser นี้จะถูกนำเข้า Firestore หากบัญชียังไม่มีข้อมูล จากนั้นข้อมูลของแต่ละเครื่องจะซิงก์แยกตาม Google account และ Firestore Rules จำกัดให้อ่าน/เขียนได้เฉพาะเจ้าของ UID เท่านั้น หากบัญชีมีข้อมูลอยู่แล้ว ระบบจะใช้ข้อมูลจากบัญชีเป็นหลักและเก็บข้อมูลเครื่องที่ต่างกันไว้เป็นสำเนาใน browser การแก้ไขที่รอซิงก์จะถูกเก็บเป็นคิวใน browser และลองส่งใหม่เมื่อเปิดเว็บหรือเข้าสู่ระบบครั้งถัดไป
