# Page snapshot

```yaml
- generic [active] [ref=e1]:
  - link "跳到主要内容" [ref=e2] [cursor=pointer]:
    - /url: "#main"
  - banner [ref=e3]:
    - link "学习中心" [ref=e4] [cursor=pointer]:
      - /url: /
      - img [ref=e5]
      - text: 学习中心
    - generic [ref=e8]: 个人学习中心
  - main [ref=e9]:
    - complementary [ref=e10]:
      - generic [ref=e12]:
        - text: 工作之外， 还有一个
        - emphasis [ref=e13]: 正在生长的你。
      - img [ref=e14]
    - generic [ref=e51]:
      - heading "欢迎回来" [level=1] [ref=e52]
      - generic [ref=e53]:
        - text: 邮箱
        - textbox "邮箱" [ref=e54]: public-star-new-account@example.test
      - generic [ref=e55]:
        - text: 密码
        - textbox "密码" [ref=e56]: [isolated-test-password-redacted]
      - alert [ref=e57]: 登录尝试较频繁，请稍等后再试；当前草稿仍保留。
      - button "登录" [ref=e58] [cursor=pointer]
      - paragraph [ref=e59]:
        - text: 还没有账号？
        - link "注册账号" [ref=e60] [cursor=pointer]:
          - /url: /register
  - alert [ref=e61]
```