/**
 * Everything the portfolio says about Mark Dave lives in this file.
 * Edit the values below and the whole site updates; no component needs to change.
 *
 * Content was ported from the previous Next.js portfolio. Fields marked `TODO(owner)` are
 * optional extras the old site did not have (screenshots, live URLs...). Leave them empty
 * and the site renders a branded fallback instead.
 *
 * Icons are Bootstrap Icons class names (https://icons.getbootstrap.com), e.g. 'bi-cpu'.
 */

/* ------------------------------------------------------------------ types */

/** A paragraph made of plain and emphasised runs, so copy can be bold without raw HTML. */
export type RichText = readonly (string | { readonly strong: string })[];

export interface SocialLink {
  readonly id: 'github' | 'facebook' | 'instagram' | 'x' | 'email';
  readonly label: string;
  readonly href: string;
  readonly icon: string;
  readonly handle: string;
}

export interface Profile {
  readonly name: string;
  readonly fullName: string;
  readonly initials: string;
  readonly role: string;
  readonly headline: string;
  readonly degree: string;
  readonly intro: string;
  readonly photo: { readonly src: string; readonly alt: string; readonly width: number; readonly height: number };
  readonly badges: readonly string[];
  readonly availability: {
    readonly label: string;
    readonly detail: string;
    readonly roles: string;
  };
  readonly email: string;
  /** Shown in the contact section. Remove the value to hide it. */
  readonly phone?: { readonly display: string; readonly href: string };
  readonly location: { readonly short: string; readonly full: string };
  readonly brand: string;
}

export interface NavLink {
  readonly id: string;
  readonly label: string;
}

export interface AboutContent {
  readonly paragraphs: readonly RichText[];
  readonly tags: readonly { readonly icon: string; readonly label: string }[];
  readonly stats: readonly { readonly value: string; readonly label: string }[];
  readonly experience: readonly {
    readonly period: string;
    readonly context: string;
    readonly role: string;
    readonly work: string;
  }[];
  readonly focus: readonly { readonly icon: string; readonly label: string; readonly items: readonly string[] }[];
  readonly currentStatus: readonly string[];
}

export interface SkillGroup {
  readonly name: string;
  readonly icon: string;
  readonly skills: readonly string[];
  /** Set on the group that describes the platform this site runs on. */
  readonly note?: string;
}

export interface Project {
  readonly id: string;
  readonly title: string;
  /** Short name used on the fallback tile when there is no screenshot. */
  readonly shortName: string;
  readonly subtitle: string;
  readonly period: string;
  readonly description: string;
  readonly features: readonly string[];
  readonly tags: readonly string[];
  readonly githubUrl: string;
  /** Public demo / live site. */
  readonly liveUrl?: string;
  /** Optional screenshot in /public/images/projects. */
  readonly screenshot?: { readonly src: string; readonly alt: string; readonly width: number; readonly height: number };
  readonly featured?: boolean;
  /** Fallback tile styling: icon + two brand colours. */
  readonly visual: { readonly icon: string; readonly from: string; readonly to: string; readonly caption?: string };
}

export interface EducationItem {
  readonly degree: string;
  readonly school: string;
  readonly period: string;
  readonly status: string;
  readonly description: string;
  readonly highlights: readonly string[];
}

export interface Achievement {
  readonly title: string;
  readonly category: string;
  readonly description: string;
  readonly icon: string;
  readonly award?: boolean;
}

export interface EventItem {
  readonly title: string;
  readonly organization: string;
  readonly type: 'Conference' | 'CTF' | 'Hackathon' | 'Competition';
  readonly icon: string;
  readonly result?: string;
  readonly description: string;
}

/* ---------------------------------------------------------------- profile */

export const PROFILE: Profile = {
  name: 'Mark Dave Zepeda',
  fullName: 'Mark Dave G. Zepeda',
  initials: 'MZ',
  role: 'Computer Engineering Graduate',
  headline: 'Developer and AI solutions builder',
  degree: 'BS Computer Engineering',
  intro:
    'BS Computer Engineering graduate specializing in AI, computer vision, and embedded systems. ' +
    'I build intelligent systems that bridge the physical and digital worlds, from real-time face ' +
    'recognition to IoT solutions.',
  photo: { src: 'images/dave-pic.jpg', alt: 'Portrait of Mark Dave G. Zepeda', width: 768, height: 768 },
  badges: ['Fresh Graduate', 'AI & IoT Builder'],
  availability: {
    label: 'Open to work, fresh graduate',
    detail: 'Open to full-time and freelance work',
    roles: 'Looking for full-time roles in AI engineering, embedded systems, or software development.',
  },
  email: 'davezepeda043@gmail.com',
  // TODO(owner): the old site listed this number publicly. Delete `phone` to hide it here.
  phone: { display: '+63 975 057 9637', href: 'tel:+639750579637' },
  location: { short: 'Bocaue, Bulacan', full: 'Batia, Bocaue, Bulacan 3018' },
  brand: 'DIWA AI Agents',
};

export const SOCIAL_LINKS: readonly SocialLink[] = [
  { id: 'github', label: 'GitHub', href: 'https://github.com/Mark0017', icon: 'bi-github', handle: 'github.com/Mark0017' },
  {
    id: 'facebook',
    label: 'Facebook',
    href: 'https://www.facebook.com/dave.0107',
    icon: 'bi-facebook',
    handle: 'facebook.com/dave.0107',
  },
  {
    id: 'instagram',
    label: 'Instagram',
    href: 'https://www.instagram.com/is.itdave/',
    icon: 'bi-instagram',
    handle: '@is.itdave',
  },
  { id: 'x', label: 'X (Twitter)', href: 'https://x.com/Mark41225', icon: 'bi-twitter-x', handle: '@Mark41225' },
  {
    id: 'email',
    label: 'Email',
    href: 'mailto:davezepeda043@gmail.com',
    icon: 'bi-envelope',
    handle: 'davezepeda043@gmail.com',
  },
];

export const NAV_LINKS: readonly NavLink[] = [
  { id: 'about', label: 'About' },
  { id: 'skills', label: 'Skills' },
  { id: 'projects', label: 'Projects' },
  { id: 'ai-solutions', label: 'AI Solutions' },
  { id: 'education', label: 'Education' },
  { id: 'contact', label: 'Contact' },
];

/* ------------------------------------------------------------------ about */

export const ABOUT: AboutContent = {
  paragraphs: [
    [
      "I'm a fresh ",
      { strong: 'Computer Engineering graduate' },
      ' from Dr. Yanga Colleges Inc. with a strong passion for artificial intelligence, computer vision, ' +
        'and embedded systems. My work focuses on building intelligent, real-world solutions that solve ' +
        'meaningful problems.',
    ],
    [
      'During my studies, I developed ',
      { strong: 'AURA, an AI-Based Uniform Detection & Facial Recognition Assistance System' },
      ', as my capstone project: a real-time access control system using YOLOv8 for uniform detection and ' +
        'InsightFace for facial recognition, powered by Firebase. I enjoy pushing the boundaries of what ' +
        'embedded systems and AI can achieve together.',
    ],
    [
      "Beyond academics, I've competed in cybersecurity CTFs, hackathons, and hardware competitions, " +
        'including placing ',
      { strong: '2nd Runner-up' },
      ' in the ICPEP Breadboarding Competition Region III. I thrive in challenging environments and am ' +
        'always looking for the next problem to solve.',
    ],
  ],
  tags: [
    { icon: 'bi-geo-alt', label: 'Bocaue, Bulacan' },
    { icon: 'bi-mortarboard', label: 'BS Computer Engineering' },
    { icon: 'bi-bank', label: 'Dr. Yanga Colleges Inc.' },
    { icon: 'bi-robot', label: 'AI & Computer Vision' },
    { icon: 'bi-cpu', label: 'Embedded Systems' },
    { icon: 'bi-trophy', label: 'Competition Finalist' },
  ],
  stats: [
    { value: '5+', label: 'Projects built' },
    { value: '4', label: 'Competitions' },
    { value: '15+', label: 'Technologies' },
    { value: '3+', label: 'Years learning' },
  ],
  // Development experience as described on the old site's project cards.
  experience: [
    {
      period: 'Nov 2025 – Jun 2026',
      context: 'Capstone project',
      role: 'Developer',
      work: 'AURA, an AI access control system with uniform detection and facial recognition.',
    },
    {
      period: '2026',
      context: 'OJT',
      role: 'Developer',
      work: 'Bel-Air Residences and Condev property websites built with Next.js and deployed on Vercel.',
    },
    {
      period: '2025',
      context: 'Collaborative project',
      role: 'Developer',
      work: 'CHatCommIoT, an AI and IoT monitoring system for electronic jeepneys.',
    },
  ],
  focus: [
    { icon: 'bi-eye', label: 'AI / Computer Vision', items: ['YOLOv8', 'OpenCV', 'InsightFace'] },
    { icon: 'bi-cpu', label: 'Embedded Systems', items: ['Arduino Uno', 'Raspberry Pi', 'ESP32'] },
    {
      icon: 'bi-shield-lock',
      label: 'Cybersecurity',
      items: ['CTF Competitor', 'DICT Hackathon', 'Security Conferences'],
    },
  ],
  currentStatus: [
    'Building personal projects',
    'Learning Docker & Cloud',
    // TODO(owner): the old footer also said "Open to Internship / OJT" (and called you an
    // Information Technology student), which conflicts with the rest of the site. Re-add if still true.
  ],
};

/* ----------------------------------------------------------------- skills */

export const SKILL_GROUPS: readonly SkillGroup[] = [
  {
    name: 'Programming Languages',
    icon: 'bi-code-slash',
    skills: ['C', 'C++', 'Python', 'Java', 'JavaScript', 'TypeScript', 'SQL'],
  },
  { name: 'Web & Frontend', icon: 'bi-window', skills: ['HTML', 'CSS', 'PHP', 'React', 'Next.js', 'Tailwind CSS'] },
  { name: 'Databases', icon: 'bi-database', skills: ['MySQL', 'PostgreSQL', 'Supabase', 'Convex', 'Firebase'] },
  { name: 'AI & Computer Vision', icon: 'bi-eye', skills: ['YOLOv8', 'OpenCV', 'InsightFace'] },
  { name: 'Embedded Systems', icon: 'bi-motherboard', skills: ['Raspberry Pi', 'Arduino Uno', 'ESP32', 'IoT'] },
  { name: 'Tools & Deployment', icon: 'bi-tools', skills: ['Git', 'GitHub', 'Vercel', 'VS Code', 'Linux'] },
];

/** The platform this site and its AI agents run on. */
export const SITE_STACK: SkillGroup = {
  name: 'Stack behind this site',
  icon: 'bi-stars',
  note: 'This portfolio, its AI assistant and the DIWA AI Agents platform are built with these.',
  skills: ['Angular', 'NestJS', 'TypeScript', 'Prisma', 'Supabase / PostgreSQL', 'Google Gemini'],
};

/** Optional per-skill icons for the chips. Skills not listed use their group's icon. */
export const SKILL_ICONS: Readonly<Record<string, string>> = {
  HTML: 'bi-filetype-html',
  CSS: 'bi-filetype-css',
  JavaScript: 'bi-filetype-js',
  TypeScript: 'bi-filetype-tsx',
  Python: 'bi-filetype-py',
  Java: 'bi-filetype-java',
  SQL: 'bi-filetype-sql',
  PHP: 'bi-filetype-php',
  Git: 'bi-git',
  GitHub: 'bi-github',
  'VS Code': 'bi-code-square',
  Linux: 'bi-terminal',
  Vercel: 'bi-triangle',
  'Raspberry Pi': 'bi-motherboard',
  'Arduino Uno': 'bi-cpu',
  ESP32: 'bi-cpu',
  IoT: 'bi-broadcast',
  Angular: 'bi-shield',
  NestJS: 'bi-hdd-stack',
  Prisma: 'bi-diagram-3',
  'Supabase / PostgreSQL': 'bi-database',
  'Google Gemini': 'bi-stars',
};

/* --------------------------------------------------------------- projects */

export const PROJECTS: readonly Project[] = [
  {
    id: 'aura',
    title: 'AURA: AI-Based Uniform Detection & Facial Recognition Assistance System',
    shortName: 'AURA',
    subtitle: 'Capstone Project, Developer',
    period: 'November 2025 – June 2026',
    description:
      "A smart access control system for Dr. Yanga's Colleges that uses computer vision and AI to verify " +
      'individuals before granting entry. Combines real-time uniform detection and facial recognition to ' +
      'ensure only authorized personnel can unlock the door.',
    features: [
      'Developed real-time uniform detection using YOLOv8 and OpenCV from live camera feeds.',
      'Integrated facial recognition using InsightFace with Firebase for identity verification.',
      'Enabled automatic door unlocking only when both uniform and face checks pass.',
    ],
    tags: ['YOLOv8', 'InsightFace', 'OpenCV', 'Python', 'Firebase'],
    // TODO(owner): link the AURA repository if it is public (this is your GitHub profile).
    githubUrl: 'https://github.com/Mark0017',
    // TODO(owner): add `screenshot` (e.g. images/projects/aura.webp) and `liveUrl` if available.
    featured: true,
    visual: { icon: 'bi-person-bounding-box', from: '#2f6fe0', to: '#3cc6a0', caption: 'Face + uniform AI access control' },
  },
  {
    id: 'chatcommiot',
    title: 'CHatCommIoT: Electronic Jeepney Monitoring System',
    shortName: 'CHatCommIoT',
    subtitle: 'Collaborative Project, Developer',
    period: '2025',
    description:
      'An AI and IoT-powered fleet tracking system that monitors electronic jeepney proximity and passenger ' +
      'capacity in real time, helping operators and commuters make informed decisions.',
    features: [
      'Built edge node scripts on Raspberry Pi for live jeepney proximity and capacity detection.',
      'Integrated Convex as the real-time backend for instant data sync across the fleet.',
      'Developed isolated dev sandboxes per contributor to safely test without affecting production.',
    ],
    tags: ['Convex', 'TypeScript', 'Python', 'Raspberry Pi', 'IoT', 'Next.js'],
    githubUrl: 'https://github.com/soraqx/commi',
    // TODO(owner): add `screenshot` and `liveUrl` if available.
    visual: { icon: 'bi-bus-front', from: '#152946', to: '#3cc6a0' },
  },
  {
    id: 'bel-air',
    title: 'Bel-Air Residences Website',
    shortName: 'Bel-Air',
    subtitle: 'OJT Project, Developer',
    period: '2026',
    description:
      'A contemporary real estate landing page showcasing Bel-Air Residences with dedicated house model ' +
      'pages, an amenities carousel, site location section, and an inquiry contact form.',
    features: [
      'Built a modular Next.js app with individual pages per house model (Athena, Samantha, Alendra).',
      'Implemented interactive amenities and nearby facilities carousels.',
      'Deployed on Vercel with fully responsive design and TypeScript throughout.',
    ],
    tags: ['Next.js', 'TypeScript', 'React', 'Tailwind CSS', 'Vercel'],
    githubUrl: 'https://github.com/Mark0017/Bel-Air-Residences-Website-OJT-2026',
    // TODO(owner): add `screenshot` and `liveUrl` if the site is public.
    visual: { icon: 'bi-house-door', from: '#2f6fe0', to: '#7ad0ff' },
  },
  {
    id: 'condev',
    title: 'Condev Property Developer Website',
    shortName: 'Condev',
    subtitle: 'OJT Project, Developer',
    period: '2026',
    description:
      'A polished real estate marketing site for Condev featuring project showcases, client testimonials, a ' +
      'careers section, and Google Sheets-integrated contact and job application forms.',
    features: [
      'Built full Next.js marketing site with hero, projects showcase, testimonials, and careers sections.',
      'Integrated contact and job application forms with Google Sheets for seamless data collection.',
      'Deployed live on Vercel with responsive layout and React Icons / Lucide React.',
    ],
    tags: ['Next.js 16', 'React 19', 'TypeScript', 'Tailwind CSS', 'Vercel', 'Lucide React'],
    githubUrl: 'https://github.com/Mark0017/Condev-Website-OJT-2026',
    liveUrl: 'https://condev-website-ojt-2026.vercel.app',
    // TODO(owner): add `screenshot` if available.
    visual: { icon: 'bi-buildings', from: '#202b49', to: '#2f6fe0' },
  },
  {
    id: 'uniform-detection',
    title: 'Uniform Detection Module',
    shortName: 'UDM',
    subtitle: 'Capstone Module, Developer',
    period: 'November 2023 – December 2023',
    description:
      'A focused computer vision module for real-time uniform detection, the foundational security layer of ' +
      'the AURA access control system. Classifies authorized uniforms from live camera feeds.',
    features: [
      'Trained a YOLOv8 model to detect and classify authorized vs. unauthorized uniforms.',
      'Processed live camera streams using OpenCV for real-time classification.',
    ],
    tags: ['YOLOv8', 'OpenCV', 'Python'],
    // TODO(owner): link the module's repository if it is public (this is your GitHub profile).
    githubUrl: 'https://github.com/Mark0017',
    visual: { icon: 'bi-camera-video', from: '#3cc6a0', to: '#b6f06a' },
  },
];

export const GITHUB_PROFILE = SOCIAL_LINKS[0];

/* ---------------------------------------------- education & achievements */

export const EDUCATION: readonly EducationItem[] = [
  {
    degree: 'Bachelor of Science in Computer Engineering',
    school: 'Dr. Yanga Colleges Inc.',
    period: 'August 2022 – 2025',
    status: 'Graduate',
    description:
      'Graduated with a BS in Computer Engineering, specializing in AI systems, embedded hardware, and software ' +
      'development. Completed a capstone project on AI-powered access control using real-time computer vision.',
    highlights: [
      'Capstone: AI-Based Intelligent Door System using YOLOv8, InsightFace & Firebase',
      'Relevant Coursework: Data Structures, Digital Systems, Embedded Systems, OOP, Database Management, Computer Networks',
      'Participated in inter-regional breadboarding, hackathon, and cybersecurity competitions',
      'Member of ICPEP (Institute of Computer Engineers of the Philippines)',
    ],
  },
];

export const CODING_JOURNEY_START = 'Started coding journey in 2022';

export const ACHIEVEMENTS: readonly Achievement[] = [
  {
    title: '2nd Runner-up, ICPEP Breadboarding Competition',
    category: 'Competition Award',
    description:
      'Placed 2nd Runner-up in the ICPEP Breadboarding Competition Region III, demonstrating excellence in ' +
      'hardware circuit design and electronics under competition conditions.',
    icon: 'bi-award',
    award: true,
  },
  {
    title: 'DICT HACK4GOV 2025 Finalist',
    category: 'Hackathon',
    description:
      'Competed in the DICT national government hackathon (Region III), developing a tech-driven solution for ' +
      'public service improvement.',
    icon: 'bi-rocket-takeoff',
  },
  {
    title: 'Trend Micro uCTF 2025 Participant',
    category: 'Cybersecurity',
    description:
      "Successfully competed in Trend Micro's university-level Capture the Flag cybersecurity challenge, tackling " +
      'real-world offensive and defensive security scenarios.',
    icon: 'bi-shield-lock',
  },
  {
    title: 'Capstone Project Excellence',
    category: 'Academic',
    description:
      'Developed an AI-Based Intelligent Door System using YOLOv8, InsightFace, and Firebase: a fully functional ' +
      'research-grade access control system.',
    icon: 'bi-robot',
  },
];

export const EVENTS: readonly EventItem[] = [
  {
    title: '4th Cybersecurity Conference',
    organization: 'Holy Angel University',
    type: 'Conference',
    icon: 'bi-mic',
    description:
      'Attended the cybersecurity conference focusing on current threats, defense strategies, and emerging ' +
      'security technologies in the Philippine IT landscape.',
  },
  {
    title: 'Trend Micro uCTF 2025',
    organization: 'Trend Micro',
    type: 'CTF',
    icon: 'bi-flag',
    result: 'Competitor',
    description:
      "Participated in Trend Micro's university-level Capture the Flag competition, tackling cybersecurity " +
      'challenges spanning web exploitation, forensics, and reverse engineering.',
  },
  {
    title: 'DICT HACK4GOV 2025 Region III',
    organization: 'Department of Information and Communications Technology',
    type: 'Hackathon',
    icon: 'bi-rocket-takeoff',
    result: 'Competitor',
    description:
      'Competed in the DICT government hackathon (Region III), developing technology solutions aimed at ' +
      'improving public services and government efficiency.',
  },
  {
    title: 'ICPEP Breadboarding Competition Region III',
    organization: 'Institute of Computer Engineers of the Philippines',
    type: 'Competition',
    icon: 'bi-trophy',
    result: '2nd Runner-up',
    description:
      'Placed 2nd Runner-up in the regional breadboarding competition, demonstrating hands-on electronics and ' +
      'circuit design skills under timed competition conditions.',
  },
];

/* ---------------------------------------------------------------- contact */

export const CONTACT = {
  heading: "Let's talk",
  intro:
    "I'm actively looking for full-time roles and exciting opportunities. Have a project or position in mind? " +
    "Let's talk.",
} as const;

/* ----------------------------------------------------------------- footer */

export const FOOTER = {
  // TODO(owner): the old footer said "Information Technology student..."; this line uses your hero intro instead.
  blurb: 'Computer Engineering graduate building intelligent systems across AI, computer vision, and embedded hardware.',
} as const;

/** Neutral starter questions for the hero assistant. They ask; they never assert facts. */
export const ASSISTANT_PROMPTS: readonly string[] = [
  'What projects have you built?',
  'What technologies do you work with?',
  'How can I contact you?',
];
