import mongoose from 'mongoose';

const { Schema } = mongoose;

const attachmentSchema = new Schema({
  file_name: String,
  file_type: String,
  file_path: String,
  size: Number,
}, { _id: true });

const commentSchema = new Schema({
  author_id: String,
  author_name: String,
  content: String,
  attachments: [attachmentSchema],
  createdAt: { type: Date, default: Date.now },
}, { _id: true });

function model(name, schema) {
  return mongoose.models[name] || mongoose.model(name, schema);
}

export const User = model('User', new Schema({
  email: { type: String, unique: true, index: true },
  passwordHash: String,
  name: String,
  bio: String,
  avatarUrl: String,
  role: { type: String, enum: ['admin', 'professor', 'student'], default: 'student' },
  status: { type: String, enum: ['active', 'pending', 'rejected'], default: 'pending' },
  banned: { type: Boolean, default: false },
  communityModerator: { type: Boolean, default: false },
  moderatorYearId: String,
}, { timestamps: true }));

export const Faculty = model('Faculty', new Schema({
  name: String,
  icon: String,
  color: String,
}, { timestamps: true }));

export const Department = model('Department', new Schema({
  name: String,
  facultyId: String,
  icon: String,
}, { timestamps: true }));

export const Program = model('Program', new Schema({
  name: String,
  code: String,
  icon: String,
}, { timestamps: true }));

export const Year = model('Year', new Schema({
  levelId: String,
  code: String,
  name: String,
}, { timestamps: true }));

export const Semester = model('Semester', new Schema({
  yearId: String,
  code: String,
  label: String,
}, { timestamps: true }));

export const Module = model('Module', new Schema({
  name: String,
  semesterId: String,
  departmentId: String,
  ownerId: String,
  professorIds: [String],
  ownerName: String,
  course_count: { type: Number, default: 0 },
}, { timestamps: true }));

export const Course = model('Course', new Schema({
  moduleId: String,
  livestreamId: String,
  title: String,
  content: String,
  yt_url: String,
  type: { type: String, default: 'normal' },
  recordingUrl: String,
  attachments: [attachmentSchema],
  attachment_count: { type: Number, default: 0 },
}, { timestamps: true }));

export const Post = model('Post', new Schema({
  authorId: String,
  authorName: String,
  content: String,
  link: String,
  attachments: [attachmentSchema],
  departmentId: String,
  yearId: String,
  likes: [String],
  favorites: [String],
  reports: [String],
  comments: [commentSchema],
}, { timestamps: true }));

export const Favorite = model('Favorite', new Schema({
  userId: String,
  courseId: String,
}, { timestamps: true }));

export const AccessRequest = model('AccessRequest', new Schema({
  moduleId: String,
  moduleName: String,
  module_name: String,
  professorId: String,
  professor_name: String,
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
}, { timestamps: true }));

export const Livestream = model('Livestream', new Schema({
  moduleId: String,
  moduleName: String,
  roomName: String,
  status: { type: String, enum: ['active', 'ended'], default: 'active' },
  hostId: String,
  hostName: String,
  recordingPath: String,
  egressId: String,
  egressStatus: String,
  endedAt: Date,
}, { timestamps: true }));

export const ChatMessage = model('ChatMessage', new Schema({
  livestreamId: String,
  senderId: String,
  senderName: String,
  message: String,
}, { timestamps: true }));

export const Notification = model('Notification', new Schema({
  userId: String,
  type: String,
  title: String,
  message: String,
  read: { type: Boolean, default: false },
  moduleId: String,
  post_id: String,
}, { timestamps: true }));
