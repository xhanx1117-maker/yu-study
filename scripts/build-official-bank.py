"""Build a private Yu: study ZIP from the two MPM distribution ZIPs."""
import argparse
import collections
import contextlib
import csv
import hashlib
import io
import json
import os
import re
import sqlite3
import tempfile
import unicodedata
import zipfile
from pathlib import Path


SOURCE = "https://www.mpm.go.kr/mpm/info/infoJobs/jobsBoard/?cntId=94&mode=view"
SUBJECTS = {
    "국어": ("국어", "국어(한문포함)"),
    "영어": ("영어", "영어(전직-행정)"),
    "행정법": ("행정법총론", "행정법"),
    "행정학": ("행정학개론", "행정학", "행정학개론(지방행정포함)", "행정학개론(시도교육청)"),
}
FIELDS = ("지문", "질문", "보조지문", *(f"선택{i}" for i in range(1, 6)))


def name(entry):
    value = entry.filename
    if not entry.flag_bits & 0x800:
        try:
            value = value.encode("cp437").decode("cp949")
        except UnicodeError:
            pass
    return unicodedata.normalize("NFC", value)


def encoded(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def build(question_zip, original_zip, output, selected):
    csv.field_size_limit(16 * 1024 * 1024)
    aliases = {alias: subject for subject in selected for alias in SUBJECTS[subject]}
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        work = Path(tmp)
        result = work / "bank.zip"
        with zipfile.ZipFile(question_zip) as source, zipfile.ZipFile(original_zip) as originals, \
                contextlib.closing(sqlite3.connect(work / "records.sqlite")) as db, zipfile.ZipFile(result, "w") as target:
            members = {name(e): e for e in source.infolist()}

            def rows(table):
                with source.open(members[table + ".csv"]) as raw, \
                        io.TextIOWrapper(raw, encoding="utf-8-sig", newline="") as stream:
                    yield from csv.DictReader(stream)

            exams = {r["시험ID"]: r for r in rows("시험")}
            papers = {r["과목행ID"]: r for r in rows("시험과목") if r["과목명"] in aliases}
            documents = collections.defaultdict(lambda: collections.defaultdict(list))
            for entry in originals.infolist():
                path = name(entry).split("/")
                if len(path) == 6 and path[0] == "선택형" and path[-1].lower().endswith(".pdf"):
                    documents[tuple(path[1:4])][path[4]].append(entry)
            warnings = collections.defaultdict(list)
            for row in rows("제외문항"):
                warnings[row["문항ID"]].append([row["심각도"], row["사유코드"]])
            answers = {}
            for row in rows("정답"):
                qid = row["문항ID"]
                if qid.rpartition("-Q")[0] in papers:
                    if qid in answers:
                        raise ValueError("중복 정답 ID " + qid)
                    answers[qid] = row
            db.execute("create table question(paper text, number integer, data blob, primary key(paper,number))")
            for table in ("문항", "문항_PDF"):
                for r in rows(table):
                    pid, qid, number = r["과목행ID"], r["문항ID"], int(r["문항번호"])
                    if pid not in papers:
                        continue
                    if qid != f"{pid}-Q{number}":
                        raise ValueError("문항 ID 불일치 " + qid)
                    answer = answers.get(qid, {})
                    codes = warnings.get(qid, [])
                    held = (table == "문항_PDF" or any(level == "제외" for level, _ in codes)
                            or answer.get("정답충돌") == "1" or answer.get("책형교차대조") == "불일치")
                    status = ("검토 필요" if held else "미확보" if not answer else
                              "가답안" if answer["정답출처"] == "정답가안" else "공개 정답")
                    item = dict(id=qid, number=number, group=r.get("중복그룹", ""), parts=[r[k] for k in FIELDS],
                                answer=answer.get("정답", ""), source=answer.get("정답출처", ""), status=status,
                                crosscheck=answer.get("책형교차대조", ""), warnings=[code for _, code in codes],
                                visual=bool(int(r.get("이미지수") or 0) or int(r.get("수식수") or 0)),
                                extraction=table)
                    if table == "문항_PDF":
                        primary = db.execute("select data from question where paper=? and number=?", (pid, number)).fetchone()
                        if primary:
                            original = json.loads(primary[0])
                            if original["extraction"] != "문항" or "alternateExtraction" in original:
                                raise ValueError("중복 PDF 문항 ID " + qid)
                            original["alternateExtraction"] = "문항_PDF"
                            db.execute("update question set data=? where paper=? and number=?",
                                       (encoded(original), pid, number))
                            continue
                    db.execute("insert into question values(?,?,?)", (pid, number, encoded(item)))
            db.commit()
            used = set()

            def asset(data, kind):
                digest = hashlib.sha256(data).hexdigest()
                if digest not in used:
                    target.writestr("assets/" + digest, data,
                                    compress_type=zipfile.ZIP_DEFLATED if kind == "json" else zipfile.ZIP_STORED)
                    used.add(digest)
                return digest

            def pdf(entries):
                # Several files in the same folder may be different editions.
                if len(entries) != 1:
                    return ""
                data = originals.read(entries[0])
                return asset(data, "pdf") if b"%PDF-" in data[:1024] else ""

            catalog, counts = [], collections.Counter()
            for pid, r in sorted(papers.items()):
                exam = exams[r["시험ID"]]
                year, exam_name, form = exam["연도"], exam["시험명"], r["책형"]
                subject, full = aliases[r["과목명"]], r["과목명전체"]
                qrows = [json.loads(data) for data, in db.execute(
                    "select data from question where paper=? order by number", (pid,))]
                if not qrows:
                    continue
                locations = documents.get((year + "_" + exam_name, full, "책형_" + form), {})
                source_pdf = pdf(locations.get("시험문제_PDF", []))
                final_pdf = pdf(locations.get("최종정답", []))
                short_exam = {"9급 공개경쟁채용시험": "국가직 9급", "7급 공개경쟁채용시험": "국가직 7급",
                              "제2회 지방직공무원 시험(7급)": "지방직 7급"}.get(exam_name, exam_name)
                if exam_name == "제1회 지방직공무원 시험" and "지방9급" in full:
                    short_exam = "지방직 9급"
                paper = dict(id=pid, examId=r["시험ID"], subjectCode=r["과목코드"], subject=subject,
                             subjectName=full, year=year, exam=short_exam, sourceExam=exam_name, form=form,
                             count=max(int(r["문항수"]), max(q["number"] for q in qrows)), available=len(qrows),
                             contentHash=asset(encoded(qrows), "json"), pdfHash=source_pdf, answerHash=final_pdf,
                             title=f"{year} {short_exam} {r['과목명']}")
                catalog.append(paper)
                counts.update(q["status"] for q in qrows)
            manifest = dict(format="yu-study-mpm", version=1, source=SOURCE, papers=catalog)
            target.writestr("catalog.json", encoded(manifest), compress_type=zipfile.ZIP_DEFLATED)
        os.replace(result, output)
    return dict(papers=len(catalog), questions=sum(counts.values()), status=dict(counts),
                originalPapers=sum(bool(p["pdfHash"]) for p in catalog),
                finalAnswerPapers=sum(bool(p["answerHash"]) for p in catalog), bytes=output.stat().st_size)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("questions", type=Path)
    parser.add_argument("originals", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--subjects", choices=list(SUBJECTS), nargs="+", default=list(SUBJECTS))
    args = parser.parse_args()
    print(json.dumps(build(args.questions, args.originals, args.output, args.subjects), ensure_ascii=False))
