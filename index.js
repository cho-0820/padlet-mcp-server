#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

const BASE_URL = "https://api.padlet.dev/v1";
const API_KEY = process.env.PADLET_API_KEY;

function padletHeaders() {
  return {
    "X-API-KEY": API_KEY,
    "Content-Type": "application/vnd.api+json",
    Accept: "application/vnd.api+json",
  };
}

async function getPadletPosts(boardId, include = "posts,sections,comments") {
  const url = `${BASE_URL}/boards/${boardId}?include=${encodeURIComponent(include)}`;
  const res = await fetch(url, { headers: padletHeaders() });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Padlet API 오류 ${res.status}: ${text}`);
  }
  return res.json();
}

async function createPost(boardId, subject, body, sectionId, color) {
  const url = `${BASE_URL}/boards/${boardId}/posts`;
  const attributes = { content: {} };
  if (subject) attributes.content.subject = subject;
  if (body) attributes.content.body = body;
  if (color) attributes.color = color;
  const postData = { data: { type: "post", attributes } };
  if (sectionId) {
    postData.data.relationships = {
      section: { data: { id: String(sectionId) } },
    };
  }
  const res = await fetch(url, {
    method: "POST",
    headers: padletHeaders(),
    body: JSON.stringify(postData),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Padlet API 오류 ${res.status}: ${text}`);
  }
  return res.json();
}

async function createComment(postId, htmlContent) {
  const url = `${BASE_URL}/posts/${postId}/comments`;
  const body = JSON.stringify({
    data: {
      type: "comment",
      attributes: { htmlContent },
    },
  });
  const res = await fetch(url, {
    method: "POST",
    headers: padletHeaders(),
    body,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Padlet API 오류 ${res.status}: ${text}`);
  }
  return res.json();
}

function stripHtml(html) {
  if (!html) return "";
  return html
    .replace(/<\/p>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<\/li>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function formatPosts(data) {
  const board = data.data;
  const included = data.included || [];
  const posts = included.filter((item) => item.type === "post");
  const sections = included.filter((item) => item.type === "section");

  const sectionMap = {};
  sections.forEach((s) => {
    sectionMap[s.id] = s.attributes?.title || `섹션 ${s.id}`;
  });

  const boardUrl = board.attributes?.webUrl?.live || board.attributes?.webUrl || "";
  const lines = [
    `📋 패들렛: ${board.attributes?.title || ""}`,
    `🔗 URL: ${boardUrl}`,
    `📝 게시물 수: ${posts.length}개`,
    "",
  ];

  posts.forEach((post, i) => {
    const attr = post.attributes || {};
    const content = attr.content || {};
    const sectionRel = post.relationships?.section?.data?.id;
    const sectionName = sectionRel ? sectionMap[sectionRel] : "미분류";
    const bodyText = stripHtml(content.bodyHtml || content.body || "");
    const authorName = attr.author?.fullName || attr.author?.shortName || "";

    lines.push(`─── 게시물 ${i + 1} [ID: ${post.id}] ───`);
    if (content.subject) lines.push(`학생: ${content.subject}`);
    if (sectionName) lines.push(`섹션: ${sectionName}`);
    if (bodyText) lines.push(`내용:\n${bodyText}`);
    if (authorName && authorName !== "익명") lines.push(`작성자: ${authorName}`);
    if (attr.createdAt) lines.push(`작성일: ${attr.createdAt.slice(0, 10)}`);
    lines.push("");
  });

  return lines.join("\n");
}

const server = new Server(
  { name: "padlet-mcp", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "get_padlet_posts",
      description: "특정 패들렛의 게시물 전체를 가져옵니다. 학생 성찰문 수집 등에 활용하세요.",
      inputSchema: {
        type: "object",
        properties: {
          board_id: {
            type: "string",
            description: "패들렛 보드 ID (패들렛 URL에서 확인 가능)",
          },
          include: {
            type: "string",
            description: "포함할 데이터 (기본값: posts,sections,comments)",
            default: "posts,sections,comments",
          },
        },
        required: ["board_id"],
      },
    },
    {
      name: "create_padlet_post",
      description: "패들렛에 새 게시물을 자동으로 생성합니다.",
      inputSchema: {
        type: "object",
        properties: {
          board_id: { type: "string", description: "게시물을 추가할 패들렛 보드 ID" },
          subject: { type: "string", description: "게시물 제목 (최대 500자)" },
          body: { type: "string", description: "게시물 본문 내용 (최대 10000자)" },
          section_id: { type: "string", description: "섹션 ID (선택사항)" },
          color: {
            type: "string",
            enum: ["red", "orange", "green", "blue", "purple"],
            description: "게시물 색상 (선택사항)",
          },
        },
        required: ["board_id"],
      },
    },
    {
      name: "create_padlet_comment",
      description: "특정 게시물에 댓글을 답니다. 학생 성찰문에 교사 피드백을 자동으로 등록할 때 활용하세요.",
      inputSchema: {
        type: "object",
        properties: {
          post_id: {
            type: "string",
            description: "댓글을 달 게시물 ID (예: post_jpoxajkNVxzyQbPE)",
          },
          content: {
            type: "string",
            description: "댓글 내용 (텍스트 또는 HTML, 최대 10000자)",
          },
        },
        required: ["post_id", "content"],
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  if (!API_KEY) {
    return {
      content: [{ type: "text", text: "오류: PADLET_API_KEY 환경변수가 설정되지 않았습니다." }],
      isError: true,
    };
  }

  try {
    if (name === "get_padlet_posts") {
      const data = await getPadletPosts(args.board_id, args.include);
      return { content: [{ type: "text", text: formatPosts(data) }] };
    }

    if (name === "create_padlet_post") {
      if (!args.subject && !args.body) {
        return {
          content: [{ type: "text", text: "오류: subject 또는 body 중 하나는 필수입니다." }],
          isError: true,
        };
      }
      const data = await createPost(args.board_id, args.subject, args.body, args.section_id, args.color);
      const post = data.data;
      const content = post.attributes?.content || {};
      return {
        content: [{
          type: "text",
          text: ["✅ 게시물 생성 완료!", `ID: ${post.id}`, content.subject ? `제목: ${content.subject}` : ""].filter(Boolean).join("\n"),
        }],
      };
    }

    if (name === "create_padlet_comment") {
      const htmlContent = args.content.replace(/\n/g, "<br>");
      const data = await createComment(args.post_id, htmlContent);
      const comment = data.data;
      return {
        content: [{
          type: "text",
          text: `✅ 댓글 등록 완료! (ID: ${comment.id})`,
        }],
      };
    }

    return {
      content: [{ type: "text", text: `알 수 없는 도구: ${name}` }],
      isError: true,
    };
  } catch (err) {
    return {
      content: [{ type: "text", text: `오류 발생: ${err.message}` }],
      isError: true,
    };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
