const mongoose = require("mongoose");

const applicationSchema = new mongoose.Schema(
  {
    name: String,
    email: String,
    jobId: { type: mongoose.Schema.Types.ObjectId, ref: "Job" },
    jobTitle: String, // required so the notification shows the job name
    resumePath: String,
    extractedSkills: [String],
    matchedSkills: [String],
    missingSkills: [String],
    score: Number,
    status: { type: String, default: "pending" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Application", applicationSchema);
