#!/bin/bash
# 启动双手柄模式的 Robosuite Joycon Web 控制系统

echo "========================================="
echo "Robosuite Joycon Web - 双手柄模式"
echo "========================================="
echo ""

# 默认参数
ENVIRONMENT="${1:-TwoArmLift}"
ROBOT1="${2:-Panda}"
ROBOT2="${3:-Panda}"
CONFIG="${4:-parallel}"
PORT="${5:-8765}"

echo "环境: $ENVIRONMENT"
echo "机器人: $ROBOT1, $ROBOT2"
echo "配置: $CONFIG"
echo "端口: $PORT"
echo ""

# 启动 Python 后端服务器
echo "正在启动后端服务器..."
python server.py \
    --environment "$ENVIRONMENT" \
    --robots "$ROBOT1" "$ROBOT2" \
    --config "$CONFIG" \
    --num-joycons 2 \
    --port "$PORT"
