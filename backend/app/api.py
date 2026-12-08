from __future__ import annotations

import asyncio

from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from fastapi.staticfiles import StaticFiles

from .domain.consumable import Consumable
from .domain.task import Task
from .household import IMAGES_DIR, Household
from .schemas import (
    ConsumableCreate,
    ConsumableRead,
    ConsumableUpdate,
    HouseholdCreate,
    HouseholdJoin,
    HouseholdRead,
    LastDoneUpdate,
    StatusUpdate,
    TaskCreate,
    TaskRead,
    read_consumable,
    read_task,
)

app = FastAPI()
household = Household()

FRONTEND_DIR = Path(__file__).resolve().parents[2] / "frontend"
MAX_IMAGE_BYTES = 2 * 1024 * 1024


def household_id(x_household_code: str = Header(...)) -> str:
    hid = household.household_id(x_household_code)
    if hid is None:
        raise HTTPException(status_code=401, detail="unknown household code")
    return hid


@app.post("/households", response_model=HouseholdRead)
def create_household(body: HouseholdCreate):
    return HouseholdRead(code=household.create_household(body.name))


@app.post("/households/join", response_model=HouseholdRead)
def join_household(body: HouseholdJoin):
    if household.household_id(body.code) is None:
        raise HTTPException(status_code=404, detail="household not found")
    return HouseholdRead(code=body.code)


@app.post("/consumables", response_model=ConsumableRead)
def create_consumable(body: ConsumableCreate, hid: str = Depends(household_id)):
    consumable = Consumable(name=body.name, period=body.period, status=body.status)
    household.add_consumable(hid, consumable)
    return read_consumable(consumable)


@app.get("/consumables", response_model=list[ConsumableRead])
def list_consumables(hid: str = Depends(household_id)):
    return [read_consumable(c) for c in household.consumables(hid)]


@app.get("/consumables/{id}", response_model=ConsumableRead)
def get_consumable(id: str, hid: str = Depends(household_id)):
    consumable = household.consumable(hid, id)
    if consumable is None:
        raise HTTPException(status_code=404, detail="consumable not found")
    return read_consumable(consumable)


@app.put("/consumables/{id}", response_model=ConsumableRead)
def update_consumable(
    id: str, body: ConsumableUpdate, hid: str = Depends(household_id)
):
    if household.consumable(hid, id) is None:
        raise HTTPException(status_code=404, detail="consumable not found")
    household.update_consumable(hid, id, body.name, body.period, body.status)
    return read_consumable(household.consumable(hid, id))


@app.put("/consumables/{id}/status", response_model=ConsumableRead)
def set_consumable_status(
    id: str, body: StatusUpdate, hid: str = Depends(household_id)
):
    if household.consumable(hid, id) is None:
        raise HTTPException(status_code=404, detail="consumable not found")
    household.set_status(hid, id, body.status)
    return read_consumable(household.consumable(hid, id))


@app.delete("/consumables/{id}", status_code=204)
def delete_consumable(id: str, hid: str = Depends(household_id)):
    if household.consumable(hid, id) is None:
        raise HTTPException(status_code=404, detail="consumable not found")
    household.delete_consumable(hid, id)


@app.put(
    "/consumables/{id}/image",
    response_model=ConsumableRead,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "image/jpeg": {"schema": {"type": "string", "format": "binary"}}
            },
        }
    },
)
async def set_consumable_image(
    id: str, request: Request, hid: str = Depends(household_id)
):
    if household.consumable(hid, id) is None:
        raise HTTPException(status_code=404, detail="consumable not found")
    data = b""
    async for chunk in request.stream():
        data += chunk
        if len(data) > MAX_IMAGE_BYTES:
            raise HTTPException(status_code=413, detail="image too large")
    if not data.startswith(b"\xff\xd8\xff"):
        raise HTTPException(status_code=415, detail="image must be a JPEG")
    household.set_image(hid, id, data)
    return read_consumable(household.consumable(hid, id))


@app.post("/tasks", response_model=TaskRead)
def create_task(body: TaskCreate, hid: str = Depends(household_id)):
    task = Task(name=body.name, period=body.period, difficulty=body.difficulty)
    household.add_task(hid, task)
    return read_task(task)


@app.get("/tasks", response_model=list[TaskRead])
def list_tasks(hid: str = Depends(household_id)):
    return [read_task(t) for t in household.tasks(hid)]


@app.post("/tasks/{id}/done", response_model=TaskRead)
def complete_task(id: str, hid: str = Depends(household_id)):
    if household.task(hid, id) is None:
        raise HTTPException(status_code=404, detail="task not found")
    household.complete_task(hid, id)
    return read_task(household.task(hid, id))


@app.put("/tasks/{id}/last_done", response_model=TaskRead)
def set_task_last_done(
    id: str, body: LastDoneUpdate, hid: str = Depends(household_id)
):
    if household.task(hid, id) is None:
        raise HTTPException(status_code=404, detail="task not found")
    household.set_last_done(hid, id, body.last_done)
    return read_task(household.task(hid, id))


@app.put("/tasks/{id}", response_model=TaskRead)
def update_task(id: str, body: TaskCreate, hid: str = Depends(household_id)):
    household.update_task(hid, id, body.name, body.period, body.difficulty)
    task = household.task(hid, id)
    if task is None:
        raise HTTPException(status_code=404, detail="task not found")
    return read_task(task)


@app.delete("/tasks/{id}", status_code=204)
def delete_task(id: str, hid: str = Depends(household_id)):
    if not household.delete_task(hid, id):
        raise HTTPException(status_code=404, detail="task not found")


def list_state(hid: str):
    return list_consumables(hid), list_tasks(hid)


@app.websocket("/changes")
async def household_changes(socket: WebSocket):
    await socket.accept()
    disconnected = None
    try:
        code = await asyncio.wait_for(socket.receive_text(), timeout=5)
        hid = await run_in_threadpool(household.household_id, code)
        if hid is None:
            await socket.close(code=1008)
            return
        disconnected = asyncio.create_task(socket.receive())
        previous = None
        while True:
            state = await run_in_threadpool(list_state, hid)
            if state != previous:
                await socket.send_text("changed")
                previous = state
            # A receive also detects disconnects when the household is idle.
            await asyncio.wait({disconnected}, timeout=1)
            if disconnected.done():
                return
    except asyncio.TimeoutError:
        await socket.close(code=1008)
    except WebSocketDisconnect:
        pass
    finally:
        if disconnected and not disconnected.done():
            disconnected.cancel()


app.mount("/images", StaticFiles(directory=IMAGES_DIR), name="images")
app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
