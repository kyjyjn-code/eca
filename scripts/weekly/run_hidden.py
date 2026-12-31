# -*- coding: utf-8 -*-
"""예약 작업이 검은 창 없이 node 스크립트를 돌리게 한다(pythonw 로 부름). 종료코드는 그대로 돌려준다.
왜: 12/28 회차가 0xC000013A(창이 닫힘)로 끊겼다. 창이 화면에 떠 있으면 닫는 순간 회차가 함께 죽는다."""
import os
import subprocess
import sys

here = os.path.dirname(os.path.abspath(__file__))
r = subprocess.run([r"C:\Program Files\nodejs\node.exe", os.path.join(here, sys.argv[1])] + sys.argv[2:],
                   cwd=os.path.dirname(os.path.dirname(here)), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                   stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW)
sys.exit(r.returncode & 0x7FFFFFFF)
