const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 5000;
const IS_CLOUD = Boolean(process.env.RENDER || process.env.RAILWAY_ENVIRONMENT);

app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));

let sendWhatsApp = (phone, msg) => {
  console.log(`📱 [WhatsApp Demo Mode] To: ${phone} | Msg: ${msg.replace(/\n/g, ' ')}`);
};

if (!IS_CLOUD) {
  try {
    const wa = require('./whatsapp');
    if (typeof wa.sendWhatsApp === 'function') {
      sendWhatsApp = wa.sendWhatsApp;
    }
  } catch (err) {
    console.log('⚠️ WhatsApp মডিউল লোড হয়নি (Demo Mode চালু):', err.message);
  }
} else {
  console.log('☁️ Cloud Mode চালু: সার্ভার সুরক্ষার জন্য WhatsApp Demo Mode-এ চলছে।');
}

const DB_FILE = path.join(__dirname, 'data.json');

function getDhakaTimeInfo() {
  const now = new Date();

  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(now);

  const time = now.toLocaleTimeString('en-US', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(now);

  const hours = Number(parts.find(p => p.type === 'hour')?.value || 0);
  const minutes = Number(parts.find(p => p.type === 'minute')?.value || 0);

  return { today, time, hours, minutes };
}

function getDefaultDB() {
  return {
    settings: { schoolName: 'Demo Smart School', lateTime: '09:15' },
    students: [
      {
        id: '1',
        admNo: '2026-001',
        name: 'Rahim Mia',
        roll: 1,
        className: 'Class 1 A',
        house: 'RED',
        status: 'ACTIVE',
        nfcId: 'CARD101',
        parentName: 'Karim Mia',
        parentWhatsapp: '01700000000'
      }
    ],
    attendance: [],
    fees: [],
    exams: [],
    teachers: [
      { id: 't1', name: 'Teacher 1', subject: 'Mathematics', phone: '01800000000' }
    ],
    notices: []
  };
}

function readDB() {
  try {
    if (!fs.existsSync(DB_FILE)) {
      const initial = getDefaultDB();
      fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2));
      return initial;
    }
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const db = raw.trim() ? JSON.parse(raw) : getDefaultDB();

    if (!db.settings) db.settings = { schoolName: 'Demo Smart School', lateTime: '09:15' };
    ['students', 'attendance', 'fees', 'exams', 'teachers', 'notices'].forEach(key => {
      if (!Array.isArray(db[key])) db[key] = [];
    });
    return db;
  } catch (err) {
    console.error('❌ Database read error:', err.message);
    return getDefaultDB();
  }
}

function saveDB(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

app.get('/api/health', (req, res) => {
  const db = readDB();
  const { today, time } = getDhakaTimeInfo();
  res.json({
    status: 'OK',
    mode: IS_CLOUD ? 'Cloud Mode' : 'Local Mode',
    bangladeshDate: today,
    bangladeshTime: time,
    totalStudents: db.students.length,
    uptimeSeconds: Math.floor(process.uptime())
  });
});

app.get('/api/stats', (req, res) => {
  const db = readDB();
  const { today } = getDhakaTimeInfo();
  const todayList = db.attendance.filter(a => a.date === today);

  res.json({
    today,
    totalStudents: db.students.filter(s => s.status === 'ACTIVE').length,
    presentToday: todayList.filter(a => a.status === 'PRESENT').length,
    lateToday: todayList.filter(a => a.status === 'LATE').length,
    absentToday: todayList.filter(a => a.status === 'ABSENT').length,
    totalFeesCollected: db.fees.reduce((sum, f) => sum + Number(f.amount || 0), 0),
    totalTeachers: db.teachers.length,
    totalNotices: db.notices.length
  });
});

app.get('/api/bootstrap', (req, res) => {
  const db = readDB();
  const { today } = getDhakaTimeInfo();
  const todayAttendance = db.attendance.filter(a => a.date === today);
  res.json({ ...db, today, todayAttendance });
});

app.post('/api/settings', (req, res) => {
  const db = readDB();
  db.settings = { ...db.settings, ...req.body };
  saveDB(db);
  res.json({ success: true, settings: db.settings });
});

app.post('/api/students', (req, res) => {
  const db = readDB();
  const rawNfc = (req.body.nfcId || `CARD${Date.now().toString().slice(-4)}`).trim().toUpperCase();

  const newStudent = {
    id: Date.now().toString(),
    admNo: req.body.admNo || `2026-00${db.students.length + 1}`,
    status: 'ACTIVE',
    house: req.body.house || 'RED',
    ...req.body,
    nfcId: rawNfc
  };

  db.students.push(newStudent);
  saveDB(db);
  res.json({ success: true, student: newStudent });
});

app.delete('/api/students/:id', (req, res) => {
  const db = readDB();
  db.students = db.students.filter(s => s.id !== req.params.id);
  saveDB(db);
  res.json({ success: true });
});

app.post('/api/scan', (req, res) => {
  const db = readDB();
  const nfcId = (req.body.nfcId || '').trim().toUpperCase();
  const mode = req.body.mode || 'IN';
  const lang = req.body.lang || 'bn';

  if (!nfcId) {
    return res.status(400).json({
      success: false,
      message: lang === 'bn' ? '⚠️ NFC কার্ড নম্বর দিন!' : '⚠️ Please provide NFC Card ID!'
    });
  }

  const student = db.students.find(s => (s.nfcId || '').toUpperCase() === nfcId);
  if (!student) {
    return res.status(404).json({
      success: false,
      message: lang === 'bn' ? '❌ অজানা NFC কার্ড!' : '❌ Unknown NFC Card!'
    });
  }

  const { today, time, hours, minutes } = getDhakaTimeInfo();
  let record = db.attendance.find(a => a.studentId === student.id && a.date === today);

  if (mode === 'IN') {
    if (record && record.status !== 'ABSENT') {
      return res.json({
        success: true,
        student,
        message: lang === 'bn'
          ? `ℹ️ ${student.name} ইতিমধ্যেই প্রবেশ করেছে (${record.inTime})`
          : `ℹ️ ${student.name} already checked IN (${record.inTime})`
      });
    }

    const [lateH, lateM] = (db.settings.lateTime || '09:15').split(':').map(Number);
    const isLate = hours > lateH || (hours === lateH && minutes > lateM);
    const status = isLate ? 'LATE' : 'PRESENT';

    if (record && record.status === 'ABSENT') {
      record.status = status;
      record.inTime = time;
    } else {
      record = {
        studentId: student.id,
        name: student.name,
        className: student.className,
        roll: student.roll,
        date: today,
        inTime: time,
        outTime: '-',
        status
      };
      db.attendance.push(record);
    }

    saveDB(db);

    const msg = lang === 'bn'
      ? `আসসালামু আলাইকুম,\nআপনার সন্তান *${student.name}* (${student.className}) আজ সময় *${time}*-এ স্কুলে প্রবেশ করেছে (${status})।\n— ${db.settings.schoolName}`
      : `Dear Parent,\nYour child *${student.name}* (${student.className}) arrived at school at *${time}* [${status}].\n— ${db.settings.schoolName}`;

    sendWhatsApp(student.parentWhatsapp, msg);

    return res.json({
      success: true,
      student,
      message: lang === 'bn'
        ? `✅ ${student.name} — প্রবেশ সফল (${status})`
        : `✅ ${student.name} — Checked IN (${status})`
    });
  } else {
    if (!record || record.status === 'ABSENT') {
      return res.status(400).json({
        success: false,
        message: lang === 'bn'
          ? `⚠️ ${student.name} আজ স্কুলে IN করেনি!`
          : `⚠️ ${student.name} has not checked IN!`
      });
    }

    record.outTime = time;
    saveDB(db);

    const msg = lang === 'bn'
      ? `আসসালামু আলাইকুম,\nআপনার সন্তান *${student.name}* আজ সময় *${time}*-এ স্কুল থেকে ছুটির পর বের হয়েছে।\n— ${db.settings.schoolName}`
      : `Dear Parent,\nYour child *${student.name}* left school at *${time}*.\n— ${db.settings.schoolName}`;

    sendWhatsApp(student.parentWhatsapp, msg);

    return res.json({
      success: true,
      student,
      message: lang === 'bn'
        ? `🏠 ${student.name} — ছুটি (OUT) সফল!`
        : `🏠 ${student.name} — Checked OUT!`
    });
  }
});

app.post('/api/attendance/manual', (req, res) => {
  const db = readDB();
  const { studentId, status, lang = 'bn', notify = true } = req.body;
  const student = db.students.find(s => s.id === studentId);
  if (!student) return res.status(404).json({ success: false, message: 'Student not found' });

  const { today, time } = getDhakaTimeInfo();
  let record = db.attendance.find(a => a.studentId === student.id && a.date === today);

  if (record) {
    record.status = status;
    if (status !== 'ABSENT' && (!record.inTime || record.inTime === '-')) {
      record.inTime = time;
    }
  } else {
    record = {
      studentId: student.id,
      name: student.name,
      className: student.className,
      roll: student.roll,
      date: today,
      inTime: status === 'ABSENT' ? '-' : time,
      outTime: '-',
      status
    };
    db.attendance.push(record);
  }

  saveDB(db);

  if (notify && (status === 'PRESENT' || status === 'LATE')) {
    const msg = lang === 'bn'
      ? `আসসালামু আলাইকুম,\nআপনার সন্তান *${student.name}* (${student.className}) আজ সময় *${record.inTime}*-এ শিক্ষকের অনুমতিক্রমে স্কুলে *${status}* হয়েছে।\n— ${db.settings.schoolName}`
      : `Dear Parent,\nYour child *${student.name}* (${student.className}) has been marked *${status}* at *${record.inTime}* by the teacher.\n— ${db.settings.schoolName}`;
    sendWhatsApp(student.parentWhatsapp, msg);
  }

  res.json({ success: true, record });
});

app.post('/api/attendance/absent-alert', (req, res) => {
  const db = readDB();
  const lang = req.body.lang || 'bn';
  const { today } = getDhakaTimeInfo();
  const markedIds = db.attendance.filter(a => a.date === today).map(a => a.studentId);
  const absents = db.students.filter(s => s.status === 'ACTIVE' && !markedIds.includes(s.id));

  absents.forEach(s => {
    db.attendance.push({
      studentId: s.id,
      name: s.name,
      className: s.className,
      roll: s.roll,
      date: today,
      inTime: '-',
      outTime: '-',
      status: 'ABSENT'
    });

    const msg = lang === 'bn'
      ? `আসসালামু আলাইকুম,\nআপনার সন্তান *${s.name}* (${s.className}, Roll: ${s.roll}) আজ *${today}* স্কুলে *অনুপস্থিত (Absent)* রয়েছে।\n— ${db.settings.schoolName}`
      : `Dear Parent,\nYour child *${s.name}* (${s.className}, Roll: ${s.roll}) is *ABSENT* today (${today}).\n— ${db.settings.schoolName}`;
    sendWhatsApp(s.parentWhatsapp, msg);
  });

  saveDB(db);
  res.json({ success: true, count: absents.length });
});

app.post('/api/fees', (req, res) => {
  const db = readDB();
  const student = db.students.find(s => s.id === req.body.studentId);
  if (!student) return res.status(404).json({ success: false, message: 'Student not found' });

  const { today } = getDhakaTimeInfo();
  const receipt = {
    id: 'RCP-' + Math.floor(10000 + Math.random() * 90000),
    studentId: student.id,
    studentName: student.name,
    className: student.className,
    feeType: req.body.feeType,
    amount: Number(req.body.amount || 0),
    date: today
  };

  db.fees.unshift(receipt);
  saveDB(db);

  const msg = req.body.lang === 'bn'
    ? `💰 *ফি রিসিট (${receipt.id})*\nনাম: *${student.name}*\nবিবরণ: ${receipt.feeType}\nজমা: *৳${receipt.amount}*\nতারিখ: ${today}\n— ${db.settings.schoolName}`
    : `💰 *Fee Receipt (${receipt.id})*\nStudent: *${student.name}*\nFee: ${receipt.feeType}\nPaid: *৳${receipt.amount}*\nDate: ${today}\n— ${db.settings.schoolName}`;

  sendWhatsApp(student.parentWhatsapp, msg);
  res.json({ success: true, receipt });
});

app.post('/api/exams', (req, res) => {
  const db = readDB();
  const student = db.students.find(s => s.id === req.body.studentId);
  if (!student) return res.status(404).json({ success: false, message: 'Student not found' });

  const marks = Number(req.body.marks || 0);
  const grade =
    marks >= 80 ? 'A+' :
    marks >= 70 ? 'A'  :
    marks >= 60 ? 'A-' :
    marks >= 50 ? 'B'  :
    marks >= 40 ? 'C'  :
    marks >= 33 ? 'D'  : 'F';

  const result = {
    id: Date.now().toString(),
    studentId: student.id,
    studentName: student.name,
    className: student.className,
    examName: req.body.examName,
    subject: req.body.subject,
    marks,
    grade
  };

  db.exams.unshift(result);
  saveDB(db);

  if (req.body.sendWa) {
    const msg = req.body.lang === 'bn'
      ? `📊 *পরীক্ষার ফলাফল*\nনাম: *${student.name}*\nপরীক্ষা: ${result.examName} (${result.subject})\nনম্বর: *${marks}/100* | গ্রেড: *${grade}*\n— ${db.settings.schoolName}`
      : `📊 *Exam Result*\nStudent: *${student.name}*\nExam: ${result.examName} (${result.subject})\nMarks: *${marks}/100* | Grade: *${grade}*\n— ${db.settings.schoolName}`;
    sendWhatsApp(student.parentWhatsapp, msg);
  }

  res.json({ success: true, result });
});

app.post('/api/teachers', (req, res) => {
  const db = readDB();
  const newTeacher = { id: Date.now().toString(), ...req.body };
  db.teachers.push(newTeacher);
  saveDB(db);
  res.json({ success: true, teacher: newTeacher });
});

app.post('/api/notices', (req, res) => {
  const db = readDB();
  const { today } = getDhakaTimeInfo();
  const notice = {
    id: Date.now().toString(),
    title: req.body.title,
    body: req.body.body,
    date: today
  };

  db.notices.unshift(notice);
  saveDB(db);

  if (req.body.broadcast) {
    db.students
      .filter(s => s.status === 'ACTIVE')
      .forEach(s => {
        sendWhatsApp(
          s.parentWhatsapp,
          `📢 *${notice.title}*\n\n${notice.body}\n\n— ${db.settings.schoolName}`
        );
      });
  }

  res.json({ success: true, notice });
});

app.use('/api', (req, res) => {
  res.status(404).json({ success: false, message: 'API route not found' });
});

app.use((err, req, res, next) => {
  console.error('🔥 Server Error:', err.message);
  res.status(500).json({ success: false, message: 'Internal Server Error' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Smart School Server চলছে: http://localhost:${PORT}`);
});
