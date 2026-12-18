const connectDB = require("./config/db");

const express = require("express");
const cors = require("cors");
const multer = require("multer");
const fs = require("fs");
const pdfParse = require("pdf-parse");
const natural = require("natural");
const mongoose = require("mongoose");

const Job = require("./models/Job");
const Application = require("./models/Application");
const User = require("./model/user"); // check: is your folder "model" or "models"?
const Notification = require("./models/notification");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const nodemailer = require("nodemailer");

const app = express();

connectDB();

app.use(cors());
app.use(express.json());

/* ================= EMAIL SETUP ================= */
const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: "yourgmail@gmail.com",
    pass: "your_app_password",
  },
});

/* ================= FILE UPLOAD ================= */
const upload = multer({ dest: "uploads/" });

const tokenizer = new natural.WordTokenizer();

/* ================= UTILS ================= */
function cleanText(text) {
  return (text || "")
    .toLowerCase()
    .replace(/power point/g, "powerpoint")
    .replace(/ms world/g, "ms word");
}

function calculateSimilarity(text1, text2) {
  const tokens1 = tokenizer.tokenize(text1.toLowerCase());
  const tokens2 = tokenizer.tokenize(text2.toLowerCase());

  const allWords = [...new Set([...tokens1, ...tokens2])];

  const vector1 = allWords.map((word) => tokens1.filter((t) => t === word).length);
  const vector2 = allWords.map((word) => tokens2.filter((t) => t === word).length);

  const dot = vector1.reduce((sum, val, i) => sum + val * vector2[i], 0);
  const mag1 = Math.sqrt(vector1.reduce((s, v) => s + v * v, 0));
  const mag2 = Math.sqrt(vector2.reduce((s, v) => s + v * v, 0));

  if (!mag1 || !mag2) return 0;

  return dot / (mag1 * mag2);
}

const skillsList = [
  "javascript", "react", "node", "git", "rest api",
  "excel", "powerpoint", "ms word", "communication",
  "teamwork", "sql", "python", "data visualization",
  "power bi", "statistics",
];

/* ================= TEST ================= */
app.get("/", (req, res) => {
  res.send("Backend running 🚀");
});

/* ================= REGISTER ================= */
app.post("/register", async (req, res) => {
  try {
    const { name, email, password, role } = req.body;

    const exist = await User.findOne({ email });
    if (exist) {
      return res.status(400).json({ message: "Email already exists ❌" });
    }

    const hashed = await bcrypt.hash(password, 10);

    const user = await User.create({ name, email, password: hashed, role });

    res.json({ message: "Registered ✅", user });
  } catch (err) {
    console.log(err);
    res.status(500).send("Register error");
  }
});

/* ================= LOGIN ================= */
app.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    const user = await User.findOne({ email });
    if (!user) return res.status(400).json({ message: "User not found" });

    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(400).json({ message: "Wrong password" });

    const token = jwt.sign({ id: user._id, role: user.role }, "secretkey", {
      expiresIn: "1d",
    });

    res.json({ token, user });
  } catch (err) {
    console.log(err);
    res.status(500).send("Login error");
  }
});

/* ================= CREATE JOB ================= */
app.post("/jobs", async (req, res) => {
  try {
    const job = await Job.create(req.body);
    res.json(job);
  } catch (err) {
    res.status(500).send("Error creating job");
  }
});

/* ================= DELETE JOB ================= */
app.delete("/jobs/:id", async (req, res) => {
  try {
    await Job.findByIdAndDelete(req.params.id);
    res.json({ message: "Job deleted ✅" });
  } catch (err) {
    console.log(err);
    res.status(500).send("Delete Error");
  }
});

/* ================= GET JOBS ================= */
app.get("/jobs", async (req, res) => {
  const jobs = await Job.find().sort({ createdAt: -1 });
  res.json(jobs);
});

/* ================= APPLY JOB ================= */
app.post("/apply/:jobId", upload.single("resume"), async (req, res) => {
  try {
    const { jobId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(jobId)) {
      return res.status(400).json({ message: "Invalid Job ID ❌" });
    }

    // FIX: check job exists BEFORE using job.title
    const job = await Job.findById(jobId);
    if (!job) return res.status(404).json({ message: "Job not found" });

    if (!req.file) {
      return res.status(400).json({ message: "Resume required ❌" });
    }

    const { name, email } = req.body;

    const buffer = fs.readFileSync(req.file.path);

    let resumeText = "";
    try {
      const pdfData = await pdfParse(buffer);
      resumeText = cleanText(pdfData.text);
    } catch {
      return res.status(400).json({ message: "Invalid PDF ❌" });
    }

    const jobText = cleanText(job.description);

    const extractedSkills = skillsList.filter((s) => resumeText.includes(s));
    const matchedSkills = extractedSkills.filter((s) => job.skillsRequired.includes(s));
    const missingSkills = job.skillsRequired.filter((s) => !extractedSkills.includes(s));

    const simple = job.skillsRequired.length
      ? (matchedSkills.length / job.skillsRequired.length) * 100
      : 0;

    const ai = calculateSimilarity(resumeText, jobText) * 100;

    const score = Math.round(simple * 0.6 + ai * 0.4);

    const application = await Application.create({
      name,
      email,
      jobId: job._id,
      jobTitle: job.title,
      resumePath: req.file.path,
      extractedSkills,
      matchedSkills,
      missingSkills,
      score,
      status: "pending",
    });

    res.json({ message: "Applied ✅", application });
  } catch (err) {
    console.log(err);
    res.status(500).send("Apply error");
  }
});

/* ================= GET APPLICATIONS ================= */
app.get("/applications/:jobId", async (req, res) => {
  try {
    const { jobId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(jobId)) {
      return res.status(400).json({ message: "Invalid Job ID ❌" });
    }

    const apps = await Application.find({ jobId }).sort({ score: -1 });

    res.json(apps);
  } catch (err) {
    console.log(err);
    res.status(500).send("Fetch error");
  }
});

/* ================= UPDATE STATUS ================= */
app.put("/applications/:id/status", async (req, res) => {
  try {
    const { status } = req.body;

    const appData = await Application.findById(req.params.id);

    if (!appData) {
      return res.status(404).json({ message: "Application not found" });
    }

    appData.status = status;

    // FIX: old applications have no jobTitle, so look it up from the Job
    if (!appData.jobTitle) {
      const job = await Job.findById(appData.jobId);
      appData.jobTitle = job?.title || "the position";
    }

    await appData.save();

    if (status === "accepted") {
      const message = `🎉 Dear ${appData.name}, You are selected for ${appData.jobTitle} job.`;

      const existingNotification = await Notification.findOne({
        email: appData.email,
        message,
      });

      if (!existingNotification) {
        await Notification.create({ email: appData.email, message });
      }

      try {
        await transporter.sendMail({
          from: "yourgmail@gmail.com",
          to: appData.email,
          subject: "Job Selected 🎉",
          text: `Congratulations ${appData.name}!\n\nYou are selected for ${appData.jobTitle} job.`,
        });
      } catch (err) {
        console.log("Email error:", err.message);
      }
    }

    res.json(appData);
  } catch (err) {
    console.log(err);
    res.status(500).send("Status error");
  }
});

/* ================= MY APPLICATIONS ================= */
app.get("/my-applications/:email", async (req, res) => {
  try {
    const applications = await Application.find({
      email: req.params.email,
    }).sort({ createdAt: -1 });

    // FIX: fill in missing job titles for old applications
    const withTitles = await Promise.all(
      applications.map(async (a) => {
        const obj = a.toObject();
        if (!obj.jobTitle) {
          const job = await Job.findById(obj.jobId);
          obj.jobTitle = job?.title || "Job removed";
        }
        return obj;
      })
    );

    res.json(withTitles);
  } catch (error) {
    console.log(error);
    res.status(500).send("Error fetching applications");
  }
});

/* ================= GET NOTIFICATIONS ================= */
app.get("/notifications/:email", async (req, res) => {
  try {
    const notifications = await Notification.find({
      email: req.params.email,
    }).sort({ createdAt: -1 });

    res.json(notifications);
  } catch (err) {
    console.log(err);
    res.status(500).send("Notification Error");
  }
});

/* ================= RESUME ANALYZER ================= */
app.post("/upload", upload.single("resume"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: "Resume required ❌" });
    }

    const buffer = fs.readFileSync(req.file.path);

    let resumeText = "";

    try {
      const pdfData = await pdfParse(buffer);
      resumeText = cleanText(pdfData.text);
    } catch {
      return res.status(400).json({ message: "Invalid PDF ❌" });
    }

    const jobDescription = cleanText(req.body.jobDescription);

    const extractedSkills = skillsList.filter((skill) => resumeText.includes(skill));
    const jobSkills = skillsList.filter((skill) => jobDescription.includes(skill));
    const matchedSkills = extractedSkills.filter((skill) => jobSkills.includes(skill));
    const missingSkills = jobSkills.filter((skill) => !extractedSkills.includes(skill));

    const simpleScore = jobSkills.length
      ? (matchedSkills.length / jobSkills.length) * 100
      : 0;

    const similarity = calculateSimilarity(resumeText, jobDescription) * 100;

    const score = Math.round(simpleScore * 0.6 + similarity * 0.4);

    res.json({ score, matchedSkills, missingSkills, extractedSkills });
  } catch (err) {
    console.log(err);
    res.status(500).send("Upload Error");
  }
});

/* ================= START ================= */
app.listen(5000, () => {
  console.log("Server running on http://localhost:5000");
});
