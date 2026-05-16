import fs from 'fs/promises';
import path from 'path';
import bcrypt from 'bcryptjs';
import { EgressClient, EncodedFileOutput, EncodedFileType, S3Upload } from 'livekit-server-sdk';
import { connectMongo, toPlain } from '../../lib/server/mongodb';
import { seedIfEmpty } from '../../lib/server/seed';
import {
  AccessRequest, ChatMessage, Course, Department, Faculty, Favorite, Livestream,
  Module, Notification, Post, Program, Semester, User, Year,
} from '../../lib/server/models';

const ok = (res, data) => res.status(200).json({ data, error: null });
const fail = (res, message, code = 400) => res.status(code).json({ data: null, error: { message } });
const MISTRAL_API_KEY = 'PJ4h8EJ8M4G51WS2WSylWYHij5E117E4';
const MISTRAL_MODELS = ['mistral-large-latest', 'mistral-medium-latest', 'mistral-small-latest'];

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function boot() {
  await connectMongo();
  await seedIfEmpty();
}

async function saveAttachment(file, prefix = 'file') {
  const name = file?.name || file?.file_name || 'attachment';
  const type = (name.split('.').pop() || 'file').toLowerCase();
  if (!file?.dataUrl) return { file_name: name, file_type: type, file_path: file?.file_path || '#', size: file?.size || 0 };
  const match = String(file.dataUrl).match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return { file_name: name, file_type: type, file_path: '#', size: file?.size || 0 };
  const safe = name.replace(/[^a-z0-9._-]/gi, '_');
  const dir = path.join(process.cwd(), 'renderer', 'public', 'uploads', prefix);
  await fs.mkdir(dir, { recursive: true });
  const filename = `${Date.now()}-${safe}`;
  await fs.writeFile(path.join(dir, filename), Buffer.from(match[2], 'base64'));
  return { file_name: name, file_type: type, file_path: `/uploads/${prefix}/${filename}`, size: file?.size || 0 };
}

function publicUser(user) {
  const plain = toPlain(user);
  if (!plain) return null;
  return {
    id: plain.id,
    _id: plain._id,
    name: plain.name,
    email: plain.email,
    role: plain.role,
    bio: plain.bio,
    avatarUrl: plain.avatarUrl,
    communityModerator: plain.communityModerator,
    createdAt: plain.createdAt,
  };
}

async function startLivekitEgress(roomName, moduleName) {
  const host = process.env.LIVEKIT_HOST || process.env.NEXT_PUBLIC_LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  const bucket = process.env.LIVEKIT_EGRESS_S3_BUCKET;
  if (!host || !apiKey || !apiSecret || !bucket) return null;

  const output = new EncodedFileOutput({
    fileType: EncodedFileType.MP4,
    filepath: `recordings/${roomName}-${Date.now()}.mp4`,
    output: {
      case: 's3',
      value: new S3Upload({
        accessKey: process.env.LIVEKIT_EGRESS_S3_ACCESS_KEY,
        secret: process.env.LIVEKIT_EGRESS_S3_SECRET,
        region: process.env.LIVEKIT_EGRESS_S3_REGION,
        bucket,
        endpoint: process.env.LIVEKIT_EGRESS_S3_ENDPOINT || undefined,
      }),
    },
  });
  const client = new EgressClient(host.replace(/^wss:/, 'https:'), apiKey, apiSecret);
  const info = await client.startRoomCompositeEgress(roomName, output, { layout: 'speaker' });
  return { egressId: info.egressId, recordingPath: output.filepath, egressStatus: String(info.status || 'started') };
}

async function stopLivekitEgress(egressId) {
  if (!egressId) return;
  const host = process.env.LIVEKIT_HOST || process.env.NEXT_PUBLIC_LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!host || !apiKey || !apiSecret) return;
  const client = new EgressClient(host.replace(/^wss:/, 'https:'), apiKey, apiSecret);
  await client.stopEgress(egressId).catch(() => {});
}

async function createNotificationsForUsers(users, payload) {
  const docs = (users || [])
    .filter(Boolean)
    .map(u => ({ ...payload, userId: String(u._id || u.id), read: false }));
  if (docs.length) await Notification.insertMany(docs);
}

async function notifyAdmins(payload) {
  const admins = await User.find({ role: 'admin', status: 'active', banned: { $ne: true } });
  await createNotificationsForUsers(admins, payload);
}

async function notifyReportReviewers(post, payload) {
  const reviewers = await User.find({
    status: 'active',
    banned: { $ne: true },
    $or: [
      { role: 'admin' },
      { role: 'student', communityModerator: true, moderatorYearId: post.yearId },
    ],
  });
  await createNotificationsForUsers(reviewers, payload);
}

async function runMistralChat({ messages, temperature = 0.35, maxTokens = 1400 }) {
  let lastError = 'Mistral request failed';

  for (let i = 0; i < MISTRAL_MODELS.length; i += 1) {
    const model = MISTRAL_MODELS[i];
    try {
      const response = await fetch('https://api.mistral.ai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${MISTRAL_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages,
          temperature,
          max_tokens: maxTokens,
        }),
      });
      const body = await response.json().catch(() => ({}));
      const content = body?.choices?.[0]?.message?.content;
      if (response.ok && content) return { result: content.trim(), model };

      lastError = body?.error?.message || body?.message || `${model} returned HTTP ${response.status}`;
    } catch (error) {
      lastError = error.message || `${model} request failed`;
    }

    if (i < MISTRAL_MODELS.length - 1) await sleep(350 * (i + 1));
  }

  throw new Error(lastError);
}

async function hydrateModule(m) {
  const mod = toPlain(m);
  if (!mod) return null;
  const [sem, dept, owner] = await Promise.all([
    Semester.findById(mod.semesterId).catch(() => null),
    Department.findById(mod.departmentId).catch(() => null),
    User.findById(mod.ownerId).catch(() => null),
  ]);
  const year = sem ? await Year.findById(sem.yearId).catch(() => null) : null;
  const program = year ? await Program.findById(year.levelId).catch(() => null) : null;
  const faculty = dept ? await Faculty.findById(dept.facultyId).catch(() => null) : null;
  return {
    ...mod,
    semester_label: sem?.label,
    year_name: year?.name,
    level_name: program?.name,
    department_name: dept?.name,
    faculty_name: faculty?.name,
    owner_name: owner?.name || mod.ownerName,
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return fail(res, 'Method not allowed', 405);
  const { action, args = {} } = req.body || {};

  try {
    await boot();
    switch (action) {
      case 'login': {
        const user = await User.findOne({ email: args.email });
        if (!user) return fail(res, 'Invalid credentials', 401);
        const valid = await bcrypt.compare(args.password || '', user.passwordHash || '');
        if (!valid) return fail(res, 'Invalid credentials', 401);
        if (user.banned) return fail(res, 'Account banned', 403);
        if (user.status !== 'active') return fail(res, 'Account pending admin approval', 403);
        return ok(res, toPlain(user));
      }
      case 'register': {
        const role = args.role === 'professor' ? 'professor' : 'student';
        const exists = await User.findOne({ email: args.email });
        if (exists) return fail(res, 'Email already exists');
        const user = await User.create({
          email: args.email,
          passwordHash: await bcrypt.hash(args.password || '', 10),
          name: args.name || args.email?.split('@')[0],
          role,
          status: 'pending',
          banned: false,
        });
        return ok(res, toPlain(user));
      }
      case 'listFaculties': return ok(res, toPlain(await Faculty.find().sort({ createdAt: 1 })));
      case 'listDepartments': return ok(res, toPlain(await Department.find({ facultyId: args.facultyId }).sort({ createdAt: 1 })));
      case 'listLevels': return ok(res, toPlain(await Program.find().sort({ createdAt: 1 })));
      case 'listYears': return ok(res, toPlain(await Year.find({ levelId: args.levelId }).sort({ createdAt: 1 })));
      case 'listSemesters': return ok(res, toPlain(await Semester.find({ yearId: args.yearId }).sort({ createdAt: 1 })));
      case 'listModulesBySemester': return ok(res, toPlain(await Module.find({ semesterId: args.semesterId }).sort({ createdAt: 1 })));
      case 'listModulesByDepartment': return ok(res, toPlain(await Module.find({ departmentId: args.departmentId }).sort({ createdAt: 1 })));
      case 'getModule': return ok(res, await hydrateModule(await Module.findById(args.id)));
      case 'listCoursesByModule': return ok(res, toPlain(await Course.find({ moduleId: args.moduleId }).sort({ createdAt: 1 })));
      case 'getCourse': return ok(res, toPlain(await Course.findById(args.id)));
      case 'listAttachments': {
        const courses = args.courseId ? await Course.find({ _id: args.courseId }) : await Course.find({ moduleId: args.moduleId });
        return ok(res, toPlain(courses.flatMap(c => c.attachments || [])));
      }
      case 'listFavorites': {
        const favs = await Favorite.find({ userId: args.userId });
        const courses = await Course.find({ _id: { $in: favs.map(f => f.courseId) } });
        return ok(res, toPlain(courses));
      }
      case 'toggleFavorite': {
        const existing = await Favorite.findOne({ userId: args.userId, courseId: args.courseId });
        if (existing) await existing.deleteOne();
        else await Favorite.create({ userId: args.userId, courseId: args.courseId });
        return ok(res, true);
      }
      case 'listPosts': {
        const q = {};
        if (args.departmentId) q.departmentId = args.departmentId;
        if (args.yearId) q.yearId = args.yearId;
        const posts = toPlain(await Post.find(q).sort({ createdAt: -1 }));
        const ids = [...new Set(posts.flatMap(p => [
          p.authorId,
          ...(p.comments || []).map(c => c.author_id),
        ]).filter(Boolean))];
        const users = await User.find({ _id: { $in: ids } }).catch(() => []);
        const byId = new Map(toPlain(users).map(u => [u.id, u]));
        return ok(res, posts.map(p => ({
          ...p,
          authorAvatarUrl: byId.get(p.authorId)?.avatarUrl,
          comments: (p.comments || []).map(c => ({ ...c, author_avatar_url: byId.get(c.author_id)?.avatarUrl })),
        })));
      }
      case 'createPost': {
        const attachments = await Promise.all((args.attachments || []).map(f => saveAttachment(f, 'posts')));
        const post = await Post.create({ authorId: args.author_id, authorName: args.author_name, content: args.content, link: args.link, departmentId: args.department_id, yearId: args.year_id, attachments, likes: [], favorites: [], reports: [], comments: [] });
        return ok(res, toPlain(post));
      }
      case 'togglePostLike': {
        const post = await Post.findById(args.postId);
        if (post) {
          post.likes = post.likes.includes(args.userId) ? post.likes.filter(x => x !== args.userId) : [...post.likes, args.userId];
          await post.save();
        }
        return ok(res, true);
      }
      case 'togglePostFavorite': {
        const post = await Post.findById(args.postId);
        if (post) {
          post.favorites = post.favorites.includes(args.userId) ? post.favorites.filter(x => x !== args.userId) : [...post.favorites, args.userId];
          await post.save();
        }
        return ok(res, true);
      }
      case 'addComment': {
        const post = await Post.findById(args.post_id);
        if (!post) return fail(res, 'Post not found', 404);
        const attachments = await Promise.all((args.attachments || []).map(f => saveAttachment(f, 'comments')));
        post.comments.push({ author_id: args.author_id, author_name: args.author_name, content: args.content, attachments });
        await post.save();
        return ok(res, toPlain(post.comments[post.comments.length - 1]));
      }
      case 'reportPost': {
        const post = await Post.findById(args.postId);
        if (post && !post.reports.includes(args.userId)) {
          post.reports.push(args.userId);
          await post.save();
          await notifyReportReviewers(post, {
            type: 'report',
            title: 'Community report',
            message: `${post.authorName || 'A user'}'s post was reported`,
            post_id: String(post._id),
          });
        }
        return ok(res, true);
      }
      case 'listReports': {
        const user = args.userId ? await User.findById(args.userId).catch(() => null) : null;
        const q = { reports: { $exists: true, $ne: [] } };
        if (user?.role === 'student' && user.communityModerator) q.yearId = user.moderatorYearId;
        return ok(res, toPlain((await Post.find(q)).map(p => ({ id: String(p._id), postId: String(p._id), author_id: p.authorId, author_name: p.authorName, content: p.content, link: p.link, attachments: p.attachments, created_at: p.createdAt, count: p.reports.length }))));
      }
      case 'deletePost': await Post.findByIdAndDelete(args.id); return ok(res, true);
      case 'dismissReports': await Post.findByIdAndUpdate(args.postId, { reports: [] }); return ok(res, true);
      case 'listUsers': return ok(res, toPlain(await User.find().sort({ createdAt: 1 })));
      case 'getUserProfile': {
        const user = await User.findById(args.userId).catch(() => null);
        if (!user || user.banned || user.status !== 'active') return fail(res, 'User not found', 404);
        return ok(res, publicUser(user));
      }
      case 'updateUserProfile': {
        const user = await User.findById(args.userId).catch(() => null);
        if (!user) return fail(res, 'User not found', 404);
        const updates = {};
        if (typeof args.name === 'string') updates.name = args.name.trim() || user.name;
        if (typeof args.email === 'string') updates.email = args.email.trim() || user.email;
        if (typeof args.bio === 'string') updates.bio = args.bio.trim();
        if (args.avatar) {
          if (!String(args.avatar.type || '').startsWith('image/')) return fail(res, 'Profile photo must be an image');
          const avatar = await saveAttachment(args.avatar, 'avatars');
          updates.avatarUrl = avatar.file_path;
        }
        const updated = await User.findByIdAndUpdate(args.userId, updates, { new: true });
        return ok(res, publicUser(updated));
      }
      case 'setBanned': await User.findByIdAndUpdate(args.userId, { banned: args.banned }); return ok(res, true);
      case 'approveUser': await User.findByIdAndUpdate(args.userId, { status: 'active' }); return ok(res, true);
      case 'assignStudentModerator': await User.findByIdAndUpdate(args.userId, { communityModerator: true, moderatorYearId: args.yearId }); return ok(res, true);
      case 'listProfessors': return ok(res, toPlain(await User.find({ role: 'professor', status: 'active' })));
      case 'listMyModules': {
        if (!args.userId || args.userId === 'admin1') return ok(res, toPlain(await Module.find().sort({ createdAt: 1 })));
        const user = await User.findById(args.userId).catch(() => null);
        if (!user) return ok(res, []);
        if (user.role === 'admin') return ok(res, toPlain(await Module.find().sort({ createdAt: 1 })));
        return ok(res, toPlain(await Module.find({ professorIds: String(user._id) }).sort({ createdAt: 1 })));
      }
      case 'createModule': {
        const owner = args.ownerId ? await User.findById(args.ownerId).catch(() => null) : null;
        const mod = await Module.create({ name: args.name, semesterId: args.semesterId, departmentId: args.departmentId, ownerId: args.ownerId, professorIds: args.ownerId ? [args.ownerId] : [], ownerName: owner?.name || 'Unassigned' });
        return ok(res, toPlain(mod));
      }
      case 'updateModule': await Module.findByIdAndUpdate(args.id, { name: args.name }); return ok(res, true);
      case 'createCourse': {
        const moduleId = args.module_id || args.moduleId;
        if (!moduleId) return fail(res, 'Module is required');
        const attachments = await Promise.all((args.attachments || []).map(f => saveAttachment(f, 'courses')));
        const course = await Course.create({ moduleId, title: args.title, content: args.content, yt_url: args.yt_url, type: args.type || 'normal', attachments, attachment_count: attachments.length });
        await Module.findByIdAndUpdate(course.moduleId, { $inc: { course_count: 1 } });
        return ok(res, toPlain(course));
      }
      case 'updateCourse': await Course.findByIdAndUpdate(args.id, { title: args.title, content: args.content, yt_url: args.yt_url }); return ok(res, true);
      case 'deleteCourse': {
        const course = await Course.findByIdAndDelete(args.id);
        if (course?.moduleId) {
          const remaining = await Course.countDocuments({ moduleId: course.moduleId });
          await Module.findByIdAndUpdate(course.moduleId, { course_count: remaining });
        }
        return ok(res, true);
      }
      case 'createAttachment': {
        const att = await saveAttachment(args.file || { name: args.file_name }, 'courses');
        att.file_name = args.file_name || att.file_name;
        att.file_type = args.file_type || att.file_type;
        await Course.findByIdAndUpdate(args.course_id, { $push: { attachments: att }, $inc: { attachment_count: 1 } });
        return ok(res, att);
      }
      case 'deleteAttachment': await Course.updateOne({ 'attachments._id': args.id }, { $pull: { attachments: { _id: args.id } }, $inc: { attachment_count: -1 } }); return ok(res, true);
      case 'getActiveLivestreamForModule': return ok(res, toPlain(await Livestream.findOne({ moduleId: args.moduleId, status: 'active' })));
      case 'listActiveLivestreams': return ok(res, toPlain(await Livestream.find({ status: 'active' }).sort({ createdAt: -1 })));
      case 'createLivestream': {
        await Livestream.updateMany({ moduleId: args.moduleId, status: 'active' }, { status: 'ended', endedAt: new Date() });
        const egress = await startLivekitEgress(args.roomName, args.moduleName).catch((e) => {
          console.warn('LiveKit egress not started:', e.message);
          return null;
        });
        const recordingPath = egress?.recordingPath || `/recordings/${args.roomName}.mp4`;
        const live = await Livestream.create({ moduleId: args.moduleId, moduleName: args.moduleName, roomName: args.roomName, hostId: args.hostId, hostName: args.hostName, recordingPath, egressId: egress?.egressId, egressStatus: egress?.egressStatus || 'not_configured', status: 'active' });
        await Notification.deleteMany({ type: 'live', moduleId: args.moduleId, read: false });
        await Notification.create({ type: 'live', title: 'Live now', message: `${args.hostName || 'Professor'} is live on ${args.moduleName}`, moduleId: args.moduleId, read: false });
        return ok(res, toPlain(live));
      }
      case 'endLivestream': {
        const live = await Livestream.findByIdAndUpdate(args.id, { status: 'ended', endedAt: new Date() }, { new: true });
        await stopLivekitEgress(live?.egressId);
        if (live) await Notification.updateMany({ type: 'live', moduleId: live.moduleId }, { read: true });
        if (live && !(await Course.findOne({ livestreamId: String(live._id) }))) {
          await Course.create({ moduleId: live.moduleId, livestreamId: String(live._id), title: `${live.moduleName} live recording`, content: 'Stored local live recording. Configure LiveKit egress to write this file path in production.', type: 'live_recording', recordingUrl: live.recordingPath });
        }
        return ok(res, true);
      }
      case 'listChat': return ok(res, toPlain(await ChatMessage.find({ livestreamId: args.livestreamId }).sort({ createdAt: 1 })));
      case 'sendChat': return ok(res, toPlain(await ChatMessage.create({ livestreamId: args.livestreamId, senderId: args.senderId, senderName: args.senderName, message: args.message })));
      case 'listNotifications': {
        const user = args.userId ? await User.findById(args.userId).catch(() => null) : null;
        const q = user?.role === 'admin'
          ? { $or: [{ userId: String(user._id) }, { userId: { $exists: false } }, { userId: null }] }
          : { userId: args.userId };
        return ok(res, toPlain(await Notification.find(q).sort({ createdAt: -1 })));
      }
      case 'markNotificationRead': await Notification.findOneAndUpdate({ _id: args.id, $or: [{ userId: args.userId }, { userId: { $exists: false } }, { userId: null }] }, { read: true }); return ok(res, true);
      case 'markAllNotificationsRead': {
        const user = args.userId ? await User.findById(args.userId).catch(() => null) : null;
        const q = user?.role === 'admin'
          ? { $or: [{ userId: String(user._id) }, { userId: { $exists: false } }, { userId: null }] }
          : { userId: args.userId };
        await Notification.updateMany(q, { read: true });
        return ok(res, true);
      }
      case 'getUnreadCount': {
        const user = args.userId ? await User.findById(args.userId).catch(() => null) : null;
        const q = user?.role === 'admin'
          ? { read: false, $or: [{ userId: String(user._id) }, { userId: { $exists: false } }, { userId: null }] }
          : { userId: args.userId, read: false };
        return ok(res, await Notification.countDocuments(q));
      }
      case 'createAccessRequest': {
        const mod = await Module.findById(args.module_id || args.moduleId);
        const existing = await AccessRequest.findOne({ moduleId: String(mod._id), professorId: args.professorId, status: 'pending' });
        if (existing) return ok(res, toPlain(existing));
        const request = await AccessRequest.create({ moduleId: String(mod._id), moduleName: args.module_name || mod.name, module_name: args.module_name || mod.name, professorId: args.professorId, professor_name: args.professor_name, status: 'pending' });
        await notifyAdmins({ type: 'access_request', title: 'Module access request', message: `${args.professor_name || 'Professor'} requested ${mod.name}`, moduleId: String(mod._id) });
        return ok(res, toPlain(request));
      }
      case 'listAccessRequests': return ok(res, toPlain(await AccessRequest.find().sort({ createdAt: -1 })));
      case 'approveAccessRequest': {
        const reqDoc = await AccessRequest.findByIdAndUpdate(args.id, { status: 'approved' }, { new: true });
        if (reqDoc) {
          await Module.findByIdAndUpdate(reqDoc.moduleId, { $addToSet: { professorIds: reqDoc.professorId } });
          await Notification.create({ userId: reqDoc.professorId, type: 'access_approved', title: 'Module access approved', message: `You can now manage ${reqDoc.moduleName || reqDoc.module_name}`, moduleId: reqDoc.moduleId, read: false });
        }
        return ok(res, true);
      }
      case 'rejectAccessRequest': {
        const reqDoc = await AccessRequest.findByIdAndUpdate(args.id, { status: 'rejected' }, { new: true });
        if (reqDoc) await Notification.create({ userId: reqDoc.professorId, type: 'access_rejected', title: 'Module access rejected', message: `Your request for ${reqDoc.moduleName || reqDoc.module_name} was rejected`, moduleId: reqDoc.moduleId, read: false });
        return ok(res, true);
      }
      case 'createUser': return ok(res, toPlain(await User.create({ email: args.email, passwordHash: await bcrypt.hash(args.password || 'changeme', 10), name: args.fullName || args.name, role: args.role, status: 'active' })));
      case 'createFaculty': return ok(res, toPlain(await Faculty.create(args)));
      case 'updateFaculty': await Faculty.findByIdAndUpdate(args.id, args); return ok(res, true);
      case 'deleteFaculty': await Faculty.findByIdAndDelete(args.id); return ok(res, true);
      case 'createDepartment': return ok(res, toPlain(await Department.create(args)));
      case 'updateDepartment': await Department.findByIdAndUpdate(args.id, args); return ok(res, true);
      case 'deleteDepartment': await Department.findByIdAndDelete(args.id); return ok(res, true);
      case 'createLevel': return ok(res, toPlain(await Program.create(args)));
      case 'updateLevel': await Program.findByIdAndUpdate(args.id, args); return ok(res, true);
      case 'deleteLevel': await Program.findByIdAndDelete(args.id); return ok(res, true);
      case 'createYear': return ok(res, toPlain(await Year.create(args)));
      case 'updateYear': await Year.findByIdAndUpdate(args.id, args); return ok(res, true);
      case 'deleteYear': await Year.findByIdAndDelete(args.id); return ok(res, true);
      case 'createSemester': return ok(res, toPlain(await Semester.create(args)));
      case 'updateSemester': await Semester.findByIdAndUpdate(args.id, args); return ok(res, true);
      case 'deleteSemester': await Semester.findByIdAndDelete(args.id); return ok(res, true);
      case 'getRecentActivity': {
        const userId = args.userId;
        const user = userId ? await User.findById(userId).catch(() => null) : null;
        const activity = [];

        const favDocs = await Favorite.find({ userId }).sort({ createdAt: -1 }).limit(5);
        const favCourses = await Course.find({ _id: { $in: favDocs.map(f => f.courseId) } });
        const courseById = new Map(toPlain(favCourses).map(c => [c.id, c]));
        favDocs.forEach(fav => {
          const course = courseById.get(String(fav.courseId));
          activity.push({
            id: `favorite-${fav._id}`,
            icon: '★',
            color: '#f59e0b',
            title: 'Added a favorite',
            detail: course?.title || 'Course saved to favorites',
            time: fav.createdAt,
            href: course?.moduleId ? `/module?id=${course.moduleId}` : '/browse',
          });
        });

        const posts = await Post.find({ authorId: userId }).sort({ createdAt: -1 }).limit(5);
        posts.forEach(post => {
          activity.push({
            id: `post-${post._id}`,
            icon: '💬',
            color: '#8b5cf6',
            title: 'Shared a community post',
            detail: String(post.content || 'Community post').slice(0, 80),
            time: post.createdAt,
            href: '/community',
          });
        });

        const commentedPosts = await Post.find({ 'comments.author_id': userId }).sort({ updatedAt: -1 }).limit(5);
        commentedPosts.forEach(post => {
          (post.comments || [])
            .filter(comment => comment.author_id === userId)
            .slice(-2)
            .forEach(comment => {
              activity.push({
                id: `comment-${comment._id}`,
                icon: '↩',
                color: '#06b6d4',
                title: 'Commented in community',
                detail: String(comment.content || 'Comment').slice(0, 80),
                time: comment.createdAt,
                href: '/community',
              });
            });
        });

        const notificationQuery = user?.role === 'admin'
          ? { $or: [{ userId: String(user._id) }, { userId: { $exists: false } }, { userId: null }] }
          : { userId };
        const notifications = await Notification.find(notificationQuery).sort({ createdAt: -1 }).limit(5);
        notifications.forEach(note => {
          activity.push({
            id: `notification-${note._id}`,
            icon: note.read ? '✓' : '!',
            color: note.read ? '#64748b' : '#ef4444',
            title: note.title || 'Notification',
            detail: note.message || 'New notification',
            time: note.createdAt,
            href: '/notifications',
          });
        });

        const liveQuery = user?.role === 'professor'
          ? { hostId: userId }
          : {};
        const streams = await Livestream.find(liveQuery).sort({ createdAt: -1 }).limit(5);
        streams.forEach(stream => {
          activity.push({
            id: `live-${stream._id}`,
            icon: stream.status === 'active' ? '●' : '▶',
            color: stream.status === 'active' ? '#ef4444' : '#10b981',
            title: stream.status === 'active' ? 'Live session is active' : 'Live session ended',
            detail: stream.moduleName || 'Live session',
            time: stream.endedAt || stream.createdAt,
            href: stream.status === 'active' ? `/live?module=${stream.moduleId}` : `/module?id=${stream.moduleId}`,
          });
        });

        return ok(res, activity
          .filter(item => item.time)
          .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())
          .slice(0, 10));
      }
      case 'getContinueLearning': return ok(res, []);
      case 'getUpcomingEvents': return ok(res, []);
      case 'generateCourse': {
        const title = args.title || 'Course';
        const topics = args.topics || '';
        const ai = await runMistralChat({
          messages: [
            {
              role: 'system',
              content: 'You create clear e-learning course drafts. Return exactly two sections: TITLE: one concise title, then CONTENT: the full lesson content.',
            },
            {
              role: 'user',
              content: `Module: ${title}\nTeacher request: ${topics || 'Create a useful introductory course.'}`,
            },
          ],
          temperature: 0.45,
          maxTokens: 2200,
        });
        return ok(res, { result: ai.result, model: ai.model });
      }
      case 'chatCourse': {
        const courseContent = String(args.courseContent || '').slice(0, 14000);
        const question = args.question || 'Summarize this course';
        const ai = await runMistralChat({
          messages: [
            {
              role: 'system',
              content: 'You are Lumen AI, a helpful course tutor. Answer in the same language as the student when possible. Use the course content as the main source, and say when the course does not contain enough information.',
            },
            {
              role: 'user',
              content: `Course content:\n${courseContent || 'No course content was provided.'}\n\nStudent request:\n${question}`,
            },
          ],
          temperature: 0.25,
          maxTokens: 1600,
        });
        return ok(res, { result: ai.result, model: ai.model });
      }
      case 'seedAll': await seedIfEmpty(); return ok(res, { message: 'Seeded' });
      default: return fail(res, `Unknown action: ${action}`, 404);
    }
  } catch (e) {
    console.error(e);
    return fail(res, e.message || 'Server error', 500);
  }
}

export const config = {
  api: { bodyParser: { sizeLimit: '25mb' } },
};
