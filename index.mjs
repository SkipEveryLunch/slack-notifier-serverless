// index.mjs

// ==============================
// 定数・環境変数
// ==============================
const SERVICE_NAME = "サーバーAPI";
const ENVIRONMENT = process.env.ENVIRONMENT || "unknown";
const DEFAULT_REGION = process.env.AWS_REGION || "ap-southeast-2";

// ==============================
// Slack 関連
// ==============================
function getSlackWebhookUrl() {
  const url = process.env.SLACK_WEBHOOK_URL;
  if (!url) {
    throw new Error("SLACK_WEBHOOK_URL environment variable is not set");
  }
  return url;
}

async function sendToSlack(text) {
  const webhookUrl = getSlackWebhookUrl();

  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });

  if (!res.ok) {
    const body = await res.text();
    console.error("Failed to send message to Slack:", res.status, body);
    throw new Error(`Slack webhook error: ${res.status}`);
  }
}

// ==============================
// メッセージ文言ヘルパー
// ==============================

// CodeBuild ステータス -> 日本語メッセージ
function formatBuildStatusJa(buildStatus) {
  if (buildStatus === "SUCCEEDED") {
    return "イメージビルド成功 :white_check_mark:";
  }
  if (buildStatus === "FAILED") {
    return "イメージビルド失敗 :x:";
  }
  // success / failed 以外は感知しない
  return null;
}

// CodePipeline ステート -> 日本語メッセージ
function formatPipelineStateJa(state) {
  if (state === "SUCCEEDED") {
    return "デプロイ成功 :white_check_mark:";
  }
  if (state === "FAILED") {
    return "デプロイ失敗 :x:";
  }
  // success / failed 以外は感知しない
  return null;
}

// ==============================
// メッセージ組み立て
// ==============================

function formatCodeBuildMessage(detail) {
  const projectName = detail["project-name"];
  const buildStatus = detail["build-status"];
  const buildId = detail["build-id"];
  const logs = detail["additional-information"]?.logs || {};
  const cloudWatchLogsUrl = logs["deep-link"];

  console.log(`[CodeBuild] Project: ${projectName}, Status: ${buildStatus}`);

  const statusText = formatBuildStatusJa(buildStatus);
  if (!statusText) {
    // success / failed 以外は通知不要
    console.log("[CodeBuild] status is not SUCCEEDED/FAILED, ignore.");
    return null;
  }

  const lines = [
    // 例: [サーバーAPI][staging] イメージビルド成功 :white_check_mark:
    `[${SERVICE_NAME}][${ENVIRONMENT}] ${statusText}`,
  ];

  if (buildId) {
    lines.push(`ビルドID: \`${buildId}\``);
  }

  if (cloudWatchLogsUrl) {
    lines.push(`ログ: ${cloudWatchLogsUrl}`);
  }

  return {
    text: lines.join("\n"),
    metadata: { project: projectName, status: buildStatus },
  };
}

function formatCodePipelineMessage(detail) {
  const pipeline = detail.pipeline;
  const state = detail.state;
  const executionId = detail["execution-id"];
  const region = detail.region || DEFAULT_REGION;

  console.log(`[CodePipeline] Pipeline: ${pipeline}, State: ${state}`);

  const stateText = formatPipelineStateJa(state);
  if (!stateText) {
    // success / failed 以外は通知不要
    console.log("[CodePipeline] state is not SUCCEEDED/FAILED, ignore.");
    return null;
  }

  const pipelineUrl =
    `https://console.aws.amazon.com/codesuite/codepipeline` +
    `/pipelines/${pipeline}/view?region=${region}`;

  const lines = [
    // 例: [サーバーAPI][staging] デプロイ成功 :white_check_mark:
    `[${SERVICE_NAME}][${ENVIRONMENT}] ${stateText}`,
  ];

  if (executionId) {
    lines.push(`実行ID: \`${executionId}\``);
  }

  lines.push(`コンソール: ${pipelineUrl}`);

  return {
    text: lines.join("\n"),
    metadata: { pipeline, state },
  };
}

// ==============================
// イベント種別ごとのルーティング
// ==============================

function buildSlackPayloadFromEvent(event) {
  const { source, detail = {}, "detail-type": detailType } = event;

  if (source === "aws.codebuild" && detailType === "CodeBuild Build State Change") {
    return formatCodeBuildMessage(detail);
  }

  if (
    source === "aws.codepipeline" &&
    detailType === "CodePipeline Pipeline Execution State Change"
  ) {
    return formatCodePipelineMessage(detail);
  }

  console.error(`Unknown event source: ${source}, detail-type: ${detailType}`);
  throw new Error(`Unsupported event source: ${source}`);
}

// ==============================
// Lambda ハンドラ
// ==============================

export const handler = async (event) => {
  console.log("=== Event from EventBridge ===");
  console.log(JSON.stringify(event, null, 2));

  const { source } = event;
  const result = buildSlackPayloadFromEvent(event);

  // success / failed 以外のイベントは無視（Slack 通知しない）
  if (!result) {
    return {
      statusCode: 200,
      body: JSON.stringify({
        message: "ignored",
        source,
      }),
    };
  }

  await sendToSlack(result.text);

  return {
    statusCode: 200,
    body: JSON.stringify({
      message: "ok",
      source,
      ...result.metadata,
    }),
  };
};
