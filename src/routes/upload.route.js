import express from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import sharp from "sharp";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireAdmin } from "../middleware/requireAdmin.js";

const router = express.Router();

const baseDir = path.join(process.cwd(), "uploads");

const ensureDir = (dir) => {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
};

const SAFE_NAME = /^[a-zA-Z0-9_-]+$/;
const SAFE_FILE = /^[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/i;

// Hanya nama folder sederhana (tanpa "/", "\" atau "..")
const getFolder = (req) => {
    const folder = req.query.folder || "misc";
    return typeof folder === "string" && SAFE_NAME.test(folder) ? folder : null;
};

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const folder = getFolder(req);
        if (!folder) {
            const error = new Error("Invalid folder");
            error.status = 400;
            return cb(error);
        }
        const dir = path.join(baseDir, folder);
        ensureDir(dir);
        cb(null, dir);
    },
    filename: (req, file, cb) => {
        const unique = Date.now() + "-" + Math.round(Math.random() * 1e9);
        cb(null, `product-${unique}.jpg`); // selalu .jpg setelah compress
    },
});

const upload = multer({
    storage,
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const allowed = ["image/jpeg", "image/png", "image/webp"];
        if (!allowed.includes(file.mimetype)) {
            const error = new Error("Only JPG, PNG, WEBP files are allowed");
            error.status = 400;
            return cb(error);
        }
        cb(null, true);
    },
});

router.post(
    "/",
    requireAuth,
    requireAdmin,
    upload.single("file"),
    async (req, res) => {
        if (!req.file) {
            return res
                .status(400)
                .json({ success: false, message: "No file uploaded" });
        }

        try {
            const tempPath = req.file.path + "_temp";
            fs.renameSync(req.file.path, tempPath);

            await sharp(tempPath)
                .rotate()
                .resize(1200, null, { withoutEnlargement: true })
                .jpeg({ quality: 85, progressive: true })
                .toFile(req.file.path);

            fs.unlinkSync(tempPath);

            const folder = getFolder(req);
            const fileUrl = `/api/uploads/${folder}/${req.file.filename}`;

            res.json({
                success: true,
                url: fileUrl,
                message: "File uploaded successfully",
                file: {
                    originalname: req.file.originalname,
                    size: req.file.size,
                    mimetype: req.file.mimetype,
                },
            });
        } catch (err) {
            console.error("Compress error:", err);
            res.status(500).json({
                success: false,
                message: "Failed to process image",
            });
        }
    },
);

router.delete("/", requireAuth, requireAdmin, (req, res) => {
    const folder = getFolder(req);
    const filename = req.query.filename;

    if (!filename) {
        return res
            .status(400)
            .json({ success: false, message: "Filename is required" });
    }

    if (!folder || typeof filename !== "string" || !SAFE_FILE.test(filename)) {
        return res
            .status(400)
            .json({ success: false, message: "Invalid folder or filename" });
    }

    const filePath = path.join(baseDir, folder, filename);
    if (!filePath.startsWith(baseDir + path.sep)) {
        return res
            .status(400)
            .json({ success: false, message: "Invalid path" });
    }

    if (!fs.existsSync(filePath)) {
        return res
            .status(404)
            .json({ success: false, message: "File not found" });
    }

    try {
        fs.unlinkSync(filePath);
        return res.json({
            success: true,
            message: "File deleted successfully",
            deleted: `/uploads/${folder}/${filename}`,
        });
    } catch (err) {
        console.error("Delete error:", err);
        return res
            .status(500)
            .json({ success: false, message: "Failed to delete file" });
    }
});

export default router;
