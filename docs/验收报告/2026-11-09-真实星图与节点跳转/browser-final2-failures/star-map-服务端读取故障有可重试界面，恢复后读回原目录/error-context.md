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
    - heading "知识星图暂时无法读取" [level=1] [ref=e10]
    - paragraph [ref=e11]: 请重新读取，或返回知识与笔记稍后再试。
    - button "重新读取星图" [ref=e12] [cursor=pointer]
    - link "返回知识与笔记" [ref=e13] [cursor=pointer]:
      - /url: /knowledge
  - contentinfo [ref=e14]:
    - generic [ref=e15]: 了解你，是为了帮助你开始，而不是给你贴标签。
    - generic [ref=e16]: 留出未知，也为新的方向留出空间。
  - alert [ref=e17]
```