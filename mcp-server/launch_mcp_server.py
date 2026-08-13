# -*- coding: utf-8 -*-
"""launch_mcp_server.py — stdio 启动入口（供 opencode / Claude Code 等 MCP 客户端调用）。

确保 sys.path / cwd 指向 mcp-server，无需外部 PYTHONPATH 配置；数据目录默认
mcp-server/data（可被 MEMORY_MCP_DATA 覆盖）。
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
os.environ.setdefault("MEMORY_MCP_DATA", os.path.join(HERE, "data"))
os.chdir(HERE)

from mcp_server.server import main  # noqa: E402

if __name__ == "__main__":
    main()
