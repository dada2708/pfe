import bcrypt from 'bcryptjs';
import { Faculty, Department, Program, Year, Semester, Module, Course, User } from './models';

const gradients = [
  'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
  'linear-gradient(135deg, #f093fb 0%, #f5576c 100%)',
  'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)',
];

export async function seedIfEmpty() {
  const count = await User.countDocuments();
  if (count > 0) return;

  const passwordHash = await bcrypt.hash('admin123', 10);
  await User.create([
    { email: 'admin@lumen.com', passwordHash, name: 'Admin User', role: 'admin', status: 'active' },
    { email: 'smith@lumen.com', passwordHash: await bcrypt.hash('prof123', 10), name: 'Dr. Smith', role: 'professor', status: 'active' },
    { email: 'alice@lumen.com', passwordHash: await bcrypt.hash('student123', 10), name: 'Alice Martin', role: 'student', status: 'active' },
  ]);

  const [f1, f2] = await Faculty.create([
    { name: 'Computer Science', icon: '💻', color: gradients[0] },
    { name: 'Engineering', icon: '⚙️', color: gradients[1] },
  ]);
  const [d1] = await Department.create([{ name: 'Software Engineering', facultyId: String(f1._id), icon: '📦' }]);
  const [p1] = await Program.create([{ name: 'Undergraduate', code: 'UG', icon: '🎓' }]);
  const [y1, y2] = await Year.create([
    { levelId: String(p1._id), code: 'Year 1', name: 'First Year' },
    { levelId: String(p1._id), code: 'Year 2', name: 'Second Year' },
  ]);
  const [s1] = await Semester.create([{ yearId: String(y1._id), code: 'S1', label: 'Semester 1' }]);
  const prof = await User.findOne({ email: 'smith@lumen.com' });
  const [m1] = await Module.create([{
    name: 'Introduction to Programming',
    semesterId: String(s1._id),
    departmentId: String(d1._id),
    ownerId: String(prof._id),
    professorIds: [String(prof._id)],
    ownerName: prof.name,
    course_count: 1,
  }]);
  await Course.create([{
    moduleId: String(m1._id),
    title: 'Variables and Data Types',
    content: 'Learn variables, constants, strings, numbers, booleans, and basic program flow.',
    type: 'normal',
    attachments: [],
  }]);
}
