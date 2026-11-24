export async function POST() {
  return Response.json(
    { code: "SETUP_REPLACED", message: "请在注册页面通过邮箱验证码创建账号。" },
    { status: 410, headers: { "Cache-Control": "no-store" } },
  );
}
