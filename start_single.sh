#!/bin/bash
# 启动单手柄模式的 Robosuite Joycon Web 控制系统

echo "========================================="
echo "Robosuite Joycon Web - 单手柄模式"
echo "========================================="
echo ""

# 默认参数
ENVIRONMENT="${1:-Lift}"
ROBOT="${2:-Panda}"
PORT="${3:-8765}"
IP="192.168.89.128"

echo "环境: $ENVIRONMENT"
echo "机器人: $ROBOT"
echo "Server: $IP"
echo "端口: $PORT"
echo ""

# 启动 Python 后端服务器
echo "正在启动后端服务器..."
python server.py \
    --environment "$ENVIRONMENT" \
    --robots "$ROBOT" \
    --num-joycons 1 \
#    --host "$IP" \
    --port "$PORT"
