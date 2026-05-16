const ok = (data) => ({ data, error: null });
const err = (message) => ({ data: null, error: { message } });

async function filePayload(file) {
  if (!file || typeof File === 'undefined' || !(file instanceof File)) return file;
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  return { name: file.name, size: file.size, type: file.type, dataUrl };
}

async function filesPayload(files = []) {
  return Promise.all(Array.from(files || []).map(filePayload));
}

async function call(action, args = {}) {
  try {
    const res = await fetch('/api/data', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, args }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.error) return err(body.error?.message || 'Request failed');
    return ok(body.data);
  } catch (e) {
    return err(e.message || 'Network error');
  }
}

export const listFaculties = () => call('listFaculties');
export const listDepartments = (facultyId) => call('listDepartments', { facultyId });
export const listLevels = () => call('listLevels');
export const listYears = (levelId) => call('listYears', { levelId });
export const listSemesters = (yearId) => call('listSemesters', { yearId });
export const listModulesBySemester = (semesterId) => call('listModulesBySemester', { semesterId });
export const listModulesByDepartment = (departmentId) => call('listModulesByDepartment', { departmentId });
export const getModule = (id) => call('getModule', { id });
export const listCoursesByModule = (moduleId) => call('listCoursesByModule', { moduleId });
export const getCourse = (id) => call('getCourse', { id });
export const listAttachments = ({ moduleId, courseId } = {}) => call('listAttachments', { moduleId, courseId });
export const listFavorites = (userId) => call('listFavorites', { userId });
export const toggleFavorite = (userId, courseId) => call('toggleFavorite', { userId, courseId });
export const deletePost = (id) => call('deletePost', { id });
export const dismissReports = (postId) => call('dismissReports', { postId });
export const listMyModules = (userId) => call('listMyModules', { userId });
export const updateCourse = (id, { title, content, yt_url }) => call('updateCourse', { id, title, content, yt_url });
export const deleteCourse = (id) => call('deleteCourse', { id });
export const deleteAttachment = (id) => call('deleteAttachment', { id });
export const listPosts = ({ departmentId, yearId } = {}) => call('listPosts', { departmentId, yearId });
export const togglePostLike = (userId, postId) => call('togglePostLike', { userId, postId });
export const togglePostFavorite = (userId, postId) => call('togglePostFavorite', { userId, postId });
export const reportPost = (postId, userId) => call('reportPost', { postId, userId });
export const listReports = (userId) => call('listReports', { userId });
export const listUsers = () => call('listUsers');
export const getUserProfile = (userId) => call('getUserProfile', { userId });
export const setBanned = (userId, banned) => call('setBanned', { userId, banned });
export const approveUser = (userId) => call('approveUser', { userId });
export const assignStudentModerator = (userId, yearId) => call('assignStudentModerator', { userId, yearId });
export const listAdminModules = (userId = 'admin1') => call('listMyModules', { userId });
export const updateModule = (id, { name }) => call('updateModule', { id, name });
export const listProfessors = () => call('listProfessors');
export const getActiveLivestreamForModule = (moduleId) => call('getActiveLivestreamForModule', { moduleId });
export const listActiveLivestreams = () => call('listActiveLivestreams');
export const endLivestream = (id) => call('endLivestream', { id });
export const listChat = (livestreamId) => call('listChat', { livestreamId });
export const sendChat = (livestreamId, senderId, senderName, message) => call('sendChat', { livestreamId, senderId, senderName, message });
export const listNotifications = (userId) => call('listNotifications', { userId });
export const markNotificationRead = (id, userId) => call('markNotificationRead', { id, userId });
export const markAllNotificationsRead = (userId) => call('markAllNotificationsRead', { userId });
export const getUnreadCount = (userId) => call('getUnreadCount', { userId });
export const listAccessRequests = () => call('listAccessRequests');
export const approveAccessRequest = (id) => call('approveAccessRequest', { id });
export const rejectAccessRequest = (id) => call('rejectAccessRequest', { id });
export const seedAll = () => call('seedAll');
export const getRecentActivity = (userId) => call('getRecentActivity', { userId });
export const getContinueLearning = (userId) => call('getContinueLearning', { userId });
export const getUpcomingEvents = () => call('getUpcomingEvents');
export const getProfile = () => ok(null);
export const generateCourse = (body) => call('generateCourse', body);
export const chatCourse = (body) => call('chatCourse', body);

export async function createCourse({ module_id, moduleId, title, content = '', yt_url = null, type = 'normal', attachments = [] }) {
  return call('createCourse', { module_id, moduleId, title, content, yt_url, type, attachments: await filesPayload(attachments) });
}

export async function createAttachment({ course_id, file, file_name, file_type = 'pdf' }) {
  return call('createAttachment', { course_id, file: await filePayload(file), file_name, file_type });
}

export async function createPost({ author_id, author_name, content, link = null, attachments = [], department_id = null, year_id = null }) {
  return call('createPost', { author_id, author_name, content, link, attachments: await filesPayload(attachments), department_id, year_id });
}

export async function addComment({ post_id, author_id, author_name, content, attachments = [] }) {
  return call('addComment', { post_id, author_id, author_name, content, attachments: await filesPayload(attachments) });
}

export async function updateUserProfile(userId, { name, email, bio, avatar }) {
  return call('updateUserProfile', { userId, name, email, bio, avatar: avatar ? await filePayload(avatar) : undefined });
}

export function createUser({ email, password, fullName, name, role }) {
  return call('createUser', { email, password, fullName, name, role });
}

export function createModule({ name, semester_id, semesterId, department_id, departmentId, owner_id, ownerId }) {
  return call('createModule', { name, semesterId: semesterId || semester_id, departmentId: departmentId || department_id, ownerId: ownerId || owner_id });
}

export function createLivestream({ moduleId, moduleName, roomName, hostId, hostName }) {
  return call('createLivestream', { moduleId, moduleName, roomName, hostId, hostName });
}

export function createAccessRequest(args) {
  return call('createAccessRequest', args);
}

export const createFaculty = ({ name, icon, color }) => call('createFaculty', { name, icon, color });
export const updateFaculty = (id, { name, icon, color }) => call('updateFaculty', { id, name, icon, color });
export const deleteFaculty = (id) => call('deleteFaculty', { id });
export const createDepartment = ({ name, facultyId, icon }) => call('createDepartment', { name, facultyId, icon });
export const updateDepartment = (id, { name, icon }) => call('updateDepartment', { id, name, icon });
export const deleteDepartment = (id) => call('deleteDepartment', { id });
export const createLevel = ({ name, code, icon }) => call('createLevel', { name, code, icon });
export const updateLevel = (id, { name, code, icon }) => call('updateLevel', { id, name, code, icon });
export const deleteLevel = (id) => call('deleteLevel', { id });
export const createYear = ({ levelId, code, name }) => call('createYear', { levelId, code, name });
export const updateYear = (id, { code, name }) => call('updateYear', { id, code, name });
export const deleteYear = (id) => call('deleteYear', { id });
export const createSemester = ({ yearId, code, label }) => call('createSemester', { yearId, code, label });
export const updateSemester = (id, { code, label }) => call('updateSemester', { id, code, label });
export const deleteSemester = (id) => call('deleteSemester', { id });

export const convex = null;
export const api = null;
