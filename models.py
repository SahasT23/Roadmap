"""
models.py – Pydantic schemas for the Roadmap Builder API.
"""

from pydantic import BaseModel, Field
from typing import Optional


class RoadmapCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    grid_width: int = Field(40, ge=10, le=200)
    grid_height: int = Field(30, ge=10, le=200)
    cell_size: int = Field(40, ge=20, le=100)


class CellCreate(BaseModel):
    label: str = ""
    shape: str = Field("rectangle", pattern=r"^(rectangle|rounded|diamond|circle|hexagon)$")
    x: int = Field(..., ge=0)
    y: int = Field(..., ge=0)
    width: int = Field(2, ge=1, le=20)
    height: int = Field(2, ge=1, le=20)
    color: str = Field("#4285F4", pattern=r"^#[0-9A-Fa-f]{6}$")
    text_color: str = Field("#FFFFFF", pattern=r"^#[0-9A-Fa-f]{6}$")
    font_size: int = Field(14, ge=8, le=48)
    shortcut: str = ""


class CellUpdate(BaseModel):
    label: Optional[str] = None
    shape: Optional[str] = None
    x: Optional[int] = None
    y: Optional[int] = None
    width: Optional[int] = None
    height: Optional[int] = None
    color: Optional[str] = None
    text_color: Optional[str] = None
    font_size: Optional[int] = None
    shortcut: Optional[str] = None


class ArrowCreate(BaseModel):
    source_cell_id: int
    target_cell_id: int
    color: str = Field("#5F6368", pattern=r"^#[0-9A-Fa-f]{6}$")
    thickness: int = Field(2, ge=1, le=8)
    style: str = Field("solid", pattern=r"^(solid|dashed|dotted)$")
    label: str = ""
    waypoints: str = "[]"


class ArrowUpdate(BaseModel):
    color: Optional[str] = None
    thickness: Optional[int] = None
    style: Optional[str] = None
    label: Optional[str] = None
    waypoints: Optional[str] = None


class GroupCreate(BaseModel):
    name: str = "Group"
    color: str = Field("#E8F0FE", pattern=r"^#[0-9A-Fa-f]{6}$")
    border_color: str = Field("#4285F4", pattern=r"^#[0-9A-Fa-f]{6}$")
    cell_ids: list[int] = []


class CellTypeCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    shape: str = Field("rectangle", pattern=r"^(rectangle|rounded|diamond|circle|hexagon)$")
    width: int = Field(2, ge=1, le=20)
    height: int = Field(2, ge=1, le=20)
    color: str = Field("#4285F4", pattern=r"^#[0-9A-Fa-f]{6}$")
    text_color: str = Field("#FFFFFF", pattern=r"^#[0-9A-Fa-f]{6}$")
    shortcut: str = ""


class ExportRequest(BaseModel):
    format: str = Field("svg", pattern=r"^(svg|png)$")
    scale: float = Field(2.0, ge=0.5, le=4.0)